package main

import (
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
)

func ev(i int) []byte { return []byte(fmt.Sprintf(`{"event_id":"e%d"}`, i)) }

func ids(items []Item) string {
	var out []string
	for _, it := range items {
		out = append(out, string(it.Data))
	}
	return strings.Join(out, " ")
}

func mustOpen(t *testing.T, dir string, max int) *Queue {
	t.Helper()
	q, err := OpenQueue(dir, max)
	if err != nil {
		t.Fatal(err)
	}
	return q
}

func TestQueueKeepsOrderAndAcks(t *testing.T) {
	q := mustOpen(t, t.TempDir(), 10)
	defer q.Close()
	for i := 1; i <= 5; i++ {
		if _, err := q.Append(ev(i)); err != nil {
			t.Fatal(err)
		}
	}
	got := q.Peek(3)
	if ids(got) != `{"event_id":"e1"} {"event_id":"e2"} {"event_id":"e3"}` {
		t.Fatalf("peek: %s", ids(got))
	}
	if q.Len() != 5 {
		t.Fatalf("peek must not remove: %d", q.Len())
	}
	if err := q.Ack(got[1].Seq); err != nil {
		t.Fatal(err)
	}
	if q.Len() != 3 || ids(q.Peek(1)) != `{"event_id":"e3"}` {
		t.Fatalf("after ack: %d %s", q.Len(), ids(q.Peek(1)))
	}
}

func TestQueueSurvivesARestart(t *testing.T) {
	dir := t.TempDir()
	q := mustOpen(t, dir, 10)
	for i := 1; i <= 4; i++ {
		q.Append(ev(i))
	}
	q.Ack(q.Peek(1)[0].Seq)
	// no Close: as if the process were killed
	q2 := mustOpen(t, dir, 10)
	defer q2.Close()
	if q2.Len() != 3 || ids(q2.Peek(3)) != `{"event_id":"e2"} {"event_id":"e3"} {"event_id":"e4"}` {
		t.Fatalf("after restart: %d %s", q2.Len(), ids(q2.Peek(3)))
	}
	q2.Append(ev(5))
	q3 := mustOpen(t, dir, 10)
	defer q3.Close()
	if q3.Len() != 4 {
		t.Fatalf("append after restart: %d", q3.Len())
	}
}

func TestQueueFullDropsTheOldestAndCounts(t *testing.T) {
	dir := t.TempDir()
	q := mustOpen(t, dir, 3)
	total := 0
	for i := 1; i <= 7; i++ {
		n, err := q.Append(ev(i))
		if err != nil {
			t.Fatal(err)
		}
		total += n
	}
	if total != 4 || q.Dropped() != 4 {
		t.Fatalf("dropped %d, counted %d", total, q.Dropped())
	}
	if ids(q.Peek(3)) != `{"event_id":"e5"} {"event_id":"e6"} {"event_id":"e7"}` {
		t.Fatalf("kept: %s", ids(q.Peek(3)))
	}
	// the drops stick across a restart
	q2 := mustOpen(t, dir, 3)
	defer q2.Close()
	if ids(q2.Peek(3)) != `{"event_id":"e5"} {"event_id":"e6"} {"event_id":"e7"}` {
		t.Fatalf("after restart: %s", ids(q2.Peek(3)))
	}
}

func TestQueueAckAfterDropsIgnoresWhatWasDropped(t *testing.T) {
	q := mustOpen(t, t.TempDir(), 2)
	defer q.Close()
	q.Append(ev(1))
	q.Append(ev(2))
	inFlight := q.Peek(2)
	q.Append(ev(3)) // drops e1 while it is being sent
	if err := q.Ack(inFlight[1].Seq); err != nil {
		t.Fatal(err)
	}
	if ids(q.Peek(5)) != `{"event_id":"e3"}` {
		t.Fatalf("left: %s", ids(q.Peek(5)))
	}
}

func TestQueueCutsOffATornRecord(t *testing.T) {
	dir := t.TempDir()
	q := mustOpen(t, dir, 10)
	q.Append(ev(1))
	q.Append(ev(2))
	q.Close()
	// a crash in the middle of an append: half a header, or a bad checksum
	for _, tail := range [][]byte{{0, 0}, append(encode(ev(3))[:10], 'x'), corrupt(encode(ev(3)))} {
		log := filepath.Join(dir, "queue-1.log")
		f, _ := os.OpenFile(log, os.O_APPEND|os.O_WRONLY, 0o600)
		f.Write(tail)
		f.Close()
		q2 := mustOpen(t, dir, 10)
		if ids(q2.Peek(5)) != `{"event_id":"e1"} {"event_id":"e2"}` {
			t.Fatalf("tail %v: %s", tail, ids(q2.Peek(5)))
		}
		// and it appends cleanly after the cut
		q2.Append(ev(9))
		q2.Close()
		q3 := mustOpen(t, dir, 10)
		if q3.Len() != 3 {
			t.Fatalf("append after cut: %d", q3.Len())
		}
		q3.Ack(q3.Peek(3)[2].Seq - 0)
		q3.Close()
		// put e1, e2 back for the next tail
		q4 := mustOpen(t, dir, 10)
		q4.Append(ev(1))
		q4.Append(ev(2))
		q4.Close()
	}
}

func corrupt(b []byte) []byte {
	c := append([]byte(nil), b...)
	c[len(c)-1] ^= 0xff
	return c
}

func TestQueueCompactsAndStillRestarts(t *testing.T) {
	dir := t.TempDir()
	q := mustOpen(t, dir, 100_000)
	big := []byte(`{"event_id":"` + strings.Repeat("x", 1000) + `"}`)
	for i := 0; i < 3000; i++ {
		q.Append(big)
	}
	items := q.Peek(2990)
	if err := q.Ack(items[len(items)-1].Seq); err != nil {
		t.Fatal(err)
	}
	logs, _ := filepath.Glob(filepath.Join(dir, "queue-*.log"))
	if len(logs) != 1 || filepath.Base(logs[0]) == "queue-1.log" {
		t.Fatalf("expected one compacted log, got %v", logs)
	}
	info, _ := os.Stat(logs[0])
	if info.Size() > 20_000 {
		t.Fatalf("compacted log is %d bytes", info.Size())
	}
	q.Append(ev(1))
	q2 := mustOpen(t, dir, 100_000)
	defer q2.Close()
	if q2.Len() != 11 || string(q2.Peek(11)[10].Data) != `{"event_id":"e1"}` {
		t.Fatalf("after compaction and restart: %d", q2.Len())
	}
}

func TestQueueIsSafeForConcurrentUse(t *testing.T) {
	q := mustOpen(t, t.TempDir(), 1000)
	defer q.Close()
	var wg sync.WaitGroup
	for w := 0; w < 8; w++ {
		wg.Add(1)
		go func(w int) {
			defer wg.Done()
			for i := 0; i < 200; i++ {
				q.Append(ev(w*1000 + i))
			}
		}(w)
	}
	acked := 0
	done := make(chan struct{})
	go func() {
		for acked < 1600 {
			items := q.Peek(50)
			if len(items) > 0 {
				q.Ack(items[len(items)-1].Seq)
				acked += len(items)
			}
		}
		close(done)
	}()
	wg.Wait()
	<-done
	if q.Len() != 0 || q.Dropped() != 0 {
		t.Fatalf("left %d, dropped %d", q.Len(), q.Dropped())
	}
}
