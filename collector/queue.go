package main

import (
	"bufio"
	"encoding/binary"
	"errors"
	"fmt"
	"hash/crc32"
	"io"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"
)

// Queue is a bounded queue of events on disk.
//
// Events are appended to a log file, each as one record: a 4-byte length, a
// 4-byte CRC-32 of the payload, then the payload. A small head file says
// which log is current and where its first unsent record starts. Sending
// moves the head forward; it never rewrites the log. When the sent part is
// big enough, the remaining records are copied to a new log and the head is
// switched to it in one rename.
//
// Each append is written to the file before Append returns, so it survives
// the process being killed. Sync flushes it to the disk itself, against a
// power cut; the collector calls it every second and on shutdown.
//
// When the queue is full, the oldest event is dropped to make room: the
// caller is never blocked or refused.
type Queue struct {
	mu      sync.Mutex
	dir     string
	max     int
	f       *os.File
	gen     uint64
	end     int64
	recs    []record
	nextSeq uint64
	dropped uint64
	notify  chan struct{}
}

type record struct {
	seq  uint64
	off  int64
	data []byte
	at   time.Time
}

// Item is one queued event as the sender sees it.
type Item struct {
	Seq  uint64
	Data []byte
	At   time.Time
}

const (
	headerSize = 8
	// the largest event the queue takes; the intake refuses bigger ones first
	maxRecord = 1 << 20
	// copy the unsent records to a new log once this much of the old one is sent
	compactAfter = 1 << 20
)

var errTorn = errors.New("torn record")

// OpenQueue opens or creates the queue in dir, holding at most max events.
// A record cut short by a crash at the end of the log is cut off.
func OpenQueue(dir string, max int) (*Queue, error) {
	if max <= 0 {
		return nil, fmt.Errorf("queue size must be positive")
	}
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return nil, err
	}
	q := &Queue{dir: dir, max: max, notify: make(chan struct{}, 1), gen: 1}
	head, err := q.readHead()
	if err != nil {
		return nil, err
	}
	if head != nil {
		q.gen = head.gen
	}
	f, err := os.OpenFile(q.logPath(q.gen), os.O_RDWR|os.O_CREATE, 0o600)
	if err != nil {
		return nil, err
	}
	q.f = f
	var start int64
	if head != nil {
		start = head.off
	}
	if err := q.load(start); err != nil {
		f.Close()
		return nil, err
	}
	q.removeOtherLogs()
	// a smaller limit than last time: keep the newest
	for len(q.recs) > q.max {
		q.recs = q.recs[1:]
		q.dropped++
	}
	if err := q.writeHead(); err != nil {
		f.Close()
		return nil, err
	}
	return q, nil
}

func (q *Queue) logPath(gen uint64) string {
	return filepath.Join(q.dir, fmt.Sprintf("queue-%d.log", gen))
}

type head struct {
	gen uint64
	off int64
}

func (q *Queue) readHead() (*head, error) {
	b, err := os.ReadFile(filepath.Join(q.dir, "head"))
	if errors.Is(err, os.ErrNotExist) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	parts := strings.Fields(string(b))
	if len(parts) != 2 {
		return nil, fmt.Errorf("unreadable head file %q", string(b))
	}
	gen, err1 := strconv.ParseUint(parts[0], 10, 64)
	off, err2 := strconv.ParseInt(parts[1], 10, 64)
	if err1 != nil || err2 != nil || gen == 0 || off < 0 {
		return nil, fmt.Errorf("unreadable head file %q", string(b))
	}
	return &head{gen, off}, nil
}

// writeHead records where the first unsent event starts, by writing a new
// head file and renaming it over the old one.
func (q *Queue) writeHead() error {
	off := q.end
	if len(q.recs) > 0 {
		off = q.recs[0].off
	}
	tmp := filepath.Join(q.dir, "head.tmp")
	if err := os.WriteFile(tmp, []byte(fmt.Sprintf("%d %d\n", q.gen, off)), 0o600); err != nil {
		return err
	}
	return os.Rename(tmp, filepath.Join(q.dir, "head"))
}

func (q *Queue) load(start int64) error {
	size, err := q.f.Seek(0, io.SeekEnd)
	if err != nil {
		return err
	}
	if start > size {
		return fmt.Errorf("head at %d is past the end of the log (%d bytes)", start, size)
	}
	r := bufio.NewReader(io.NewSectionReader(q.f, start, size-start))
	off := start
	now := time.Now()
	for {
		data, n, err := readRecord(r)
		if err == io.EOF {
			break
		}
		if err != nil {
			// a crash part-way through an append: drop the partial record
			if err := q.f.Truncate(off); err != nil {
				return err
			}
			break
		}
		q.nextSeq++
		q.recs = append(q.recs, record{seq: q.nextSeq, off: off, data: data, at: now})
		off += n
	}
	q.end = off
	return nil
}

func readRecord(r io.Reader) ([]byte, int64, error) {
	var hdr [headerSize]byte
	if _, err := io.ReadFull(r, hdr[:]); err != nil {
		if err == io.EOF {
			return nil, 0, io.EOF
		}
		return nil, 0, errTorn
	}
	n := binary.BigEndian.Uint32(hdr[0:4])
	sum := binary.BigEndian.Uint32(hdr[4:8])
	if n == 0 || n > maxRecord {
		return nil, 0, errTorn
	}
	data := make([]byte, n)
	if _, err := io.ReadFull(r, data); err != nil {
		return nil, 0, errTorn
	}
	if crc32.ChecksumIEEE(data) != sum {
		return nil, 0, errTorn
	}
	return data, int64(headerSize + n), nil
}

func encode(data []byte) []byte {
	buf := make([]byte, headerSize+len(data))
	binary.BigEndian.PutUint32(buf[0:4], uint32(len(data)))
	binary.BigEndian.PutUint32(buf[4:8], crc32.ChecksumIEEE(data))
	copy(buf[headerSize:], data)
	return buf
}

func (q *Queue) removeOtherLogs() {
	mine := filepath.Base(q.logPath(q.gen))
	matches, _ := filepath.Glob(filepath.Join(q.dir, "queue-*.log"))
	for _, m := range matches {
		if filepath.Base(m) != mine {
			os.Remove(m)
		}
	}
}

// Append adds an event at the back. When the queue is full it drops the
// oldest first, and says how many it dropped.
func (q *Queue) Append(data []byte) (dropped int, err error) {
	if len(data) == 0 || len(data) > maxRecord {
		return 0, fmt.Errorf("event size %d is out of range", len(data))
	}
	q.mu.Lock()
	defer q.mu.Unlock()
	buf := encode(data)
	if _, err := q.f.WriteAt(buf, q.end); err != nil {
		return 0, err
	}
	for len(q.recs) >= q.max {
		q.recs = q.recs[1:]
		q.dropped++
		dropped++
	}
	q.nextSeq++
	q.recs = append(q.recs, record{seq: q.nextSeq, off: q.end, data: data, at: time.Now()})
	q.end += int64(len(buf))
	if dropped > 0 {
		if err := q.writeHead(); err != nil {
			return dropped, err
		}
	}
	select {
	case q.notify <- struct{}{}:
	default:
	}
	return dropped, q.maybeCompact()
}

// Peek returns up to n events from the front, oldest first, without removing them.
func (q *Queue) Peek(n int) []Item {
	q.mu.Lock()
	defer q.mu.Unlock()
	if n > len(q.recs) {
		n = len(q.recs)
	}
	out := make([]Item, n)
	for i := 0; i < n; i++ {
		r := q.recs[i]
		out[i] = Item{Seq: r.seq, Data: r.data, At: r.at}
	}
	return out
}

// Ack removes every event up to and including seq: they were sent, or
// dead-lettered. Events dropped in the meantime are already gone.
func (q *Queue) Ack(seq uint64) error {
	q.mu.Lock()
	defer q.mu.Unlock()
	i := 0
	for i < len(q.recs) && q.recs[i].seq <= seq {
		i++
	}
	if i == 0 {
		return nil
	}
	q.recs = q.recs[i:]
	if err := q.writeHead(); err != nil {
		return err
	}
	return q.maybeCompact()
}

func (q *Queue) maybeCompact() error {
	headOff := q.end
	if len(q.recs) > 0 {
		headOff = q.recs[0].off
	}
	if headOff < compactAfter || headOff*2 < q.end {
		return nil
	}
	gen := q.gen + 1
	f, err := os.OpenFile(q.logPath(gen), os.O_RDWR|os.O_CREATE|os.O_TRUNC, 0o600)
	if err != nil {
		return err
	}
	w := bufio.NewWriter(f)
	offs := make([]int64, len(q.recs))
	var off int64
	for i, r := range q.recs {
		offs[i] = off
		buf := encode(r.data)
		if _, err := w.Write(buf); err != nil {
			f.Close()
			return err
		}
		off += int64(len(buf))
	}
	if err := w.Flush(); err != nil {
		f.Close()
		return err
	}
	if err := f.Sync(); err != nil {
		f.Close()
		return err
	}
	old, oldGen := q.f, q.gen
	oldEnd := q.end
	q.f, q.gen, q.end = f, gen, off
	for i := range q.recs {
		q.recs[i].off = offs[i]
	}
	// the switch: until this rename lands, the old log and head stay in force
	if err := q.writeHead(); err != nil {
		q.f, q.gen, q.end = old, oldGen, oldEnd
		f.Close()
		return err
	}
	syncDir(q.dir)
	old.Close()
	os.Remove(q.logPath(oldGen))
	return nil
}

func syncDir(dir string) {
	if d, err := os.Open(dir); err == nil {
		d.Sync()
		d.Close()
	}
}

// Sync flushes the log and the head to the disk.
func (q *Queue) Sync() error {
	q.mu.Lock()
	defer q.mu.Unlock()
	if err := q.f.Sync(); err != nil {
		return err
	}
	syncDir(q.dir)
	return nil
}

// Len is the number of events waiting.
func (q *Queue) Len() int {
	q.mu.Lock()
	defer q.mu.Unlock()
	return len(q.recs)
}

// Oldest is when the event at the front was queued, or zero when empty.
func (q *Queue) Oldest() time.Time {
	q.mu.Lock()
	defer q.mu.Unlock()
	if len(q.recs) == 0 {
		return time.Time{}
	}
	return q.recs[0].at
}

// Dropped counts events dropped because the queue was full, since it was opened.
func (q *Queue) Dropped() uint64 {
	q.mu.Lock()
	defer q.mu.Unlock()
	return q.dropped
}

// Notify is signalled after each append.
func (q *Queue) Notify() <-chan struct{} { return q.notify }

// Close syncs and closes the log.
func (q *Queue) Close() error {
	q.mu.Lock()
	defer q.mu.Unlock()
	q.f.Sync()
	return q.f.Close()
}
