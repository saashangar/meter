package main

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"math/rand/v2"
	"net/http"
	"os"
	"path/filepath"
	"sync"
	"sync/atomic"
	"time"
)

// Sender moves events from the queue to Meter's ingest, POST /usage, one
// request per event as the API takes them. A batch is the events at the
// front of the queue, sent together when there are enough of them or the
// oldest has waited long enough.
//
// Every event keeps its event_id, so the API counts a resent event once.
// That is what makes it safe to send again after any doubt: a crash before
// the queue recorded the send, a timeout after the API had saved it.
//
//   - 2xx: sent.
//   - a network error, a timeout, 5xx, 408 or 429: Meter is busy or away.
//     The batch waits, backing off with jitter, and is sent again.
//   - any other 4xx: Meter's answer is no, and sending again won't change
//     it. The event goes to the dead letter with the reason.
type Sender struct {
	q       *Queue
	dead    *DeadLetter
	stats   *Stats
	client  *http.Client
	url     string
	key     string
	size    int
	age     time.Duration
	backoff Backoff
	workers int
	// sleep waits, or returns early when ctx ends; tests replace it
	sleep func(ctx context.Context, d time.Duration) error
}

// requestTimeout bounds one POST; past it, the event counts as not sent.
const requestTimeout = 10 * time.Second

// sendWorkers is how many events of a batch are in flight at once.
const sendWorkers = 8

func NewSender(c Config, q *Queue, dead *DeadLetter, stats *Stats) *Sender {
	return &Sender{
		q:       q,
		dead:    dead,
		stats:   stats,
		client:  &http.Client{Timeout: requestTimeout},
		url:     c.MeterURL + "/usage",
		key:     c.APIKey,
		size:    c.BatchSize,
		age:     c.BatchAge,
		backoff: Backoff{Min: c.RetryMin, Max: c.RetryMax, Rand: rand.Float64},
		workers: sendWorkers,
		sleep:   sleepCtx,
	}
}

func sleepCtx(ctx context.Context, d time.Duration) error {
	t := time.NewTimer(d)
	defer t.Stop()
	select {
	case <-t.C:
		return nil
	case <-ctx.Done():
		return ctx.Err()
	}
}

// Backoff doubles from Min up to Max, and waits a random time between half
// and all of that, so many collectors coming back at once spread out.
type Backoff struct {
	Min, Max time.Duration
	Rand     func() float64
}

func (b Backoff) Delay(attempt int) time.Duration {
	d := b.Min
	for i := 1; i < attempt && d < b.Max; i++ {
		d *= 2
	}
	if d > b.Max {
		d = b.Max
	}
	return d/2 + time.Duration(b.Rand()*float64(d/2))
}

// Run sends until ctx ends. Whatever is still queued then stays on disk.
func (s *Sender) Run(ctx context.Context) {
	attempt := 0
	for {
		if err := s.waitForBatch(ctx); err != nil {
			return
		}
		done, err := s.flush(ctx)
		if ctx.Err() != nil {
			return
		}
		if err != nil {
			attempt++
			s.stats.retries.Add(1)
			if s.sleep(ctx, s.backoff.Delay(attempt)) != nil {
				return
			}
			continue
		}
		if done > 0 {
			attempt = 0
		}
	}
}

// waitForBatch returns when the front of the queue should be sent.
func (s *Sender) waitForBatch(ctx context.Context) error {
	for {
		n := s.q.Len()
		if n >= s.size {
			return nil
		}
		wait := time.Hour
		if n > 0 {
			left := s.age - time.Since(s.q.Oldest())
			if left <= 0 {
				return nil
			}
			wait = left
		}
		t := time.NewTimer(wait)
		select {
		case <-ctx.Done():
			t.Stop()
			return ctx.Err()
		case <-s.q.Notify():
		case <-t.C:
		}
		t.Stop()
	}
}

// Drain sends everything queued, ignoring the batch age, until the queue
// is empty, Meter stops answering, or ctx ends. For shutdown.
func (s *Sender) Drain(ctx context.Context) error {
	for s.q.Len() > 0 {
		if _, err := s.flush(ctx); err != nil {
			return err
		}
		if ctx.Err() != nil {
			return ctx.Err()
		}
	}
	return nil
}

type outcome struct {
	status int
	err    error
}

// retry says whether to send it again later. No status means no answer.
func (o outcome) retry() bool {
	if o.status == 0 {
		return true
	}
	return o.status >= 500 || o.status == http.StatusRequestTimeout || o.status == http.StatusTooManyRequests
}

// flush sends one batch from the front of the queue and removes what is
// settled: sent, or dead-lettered. It removes only an unbroken run from the
// front, so after a failure part-way the rest is sent again, and the API's
// event_id check keeps those counted once.
func (s *Sender) flush(ctx context.Context) (int, error) {
	batch := s.q.Peek(s.size)
	if len(batch) == 0 {
		return 0, nil
	}
	results := make([]outcome, len(batch))
	var next atomic.Int64
	var wg sync.WaitGroup
	for w := 0; w < s.workers && w < len(batch); w++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for {
				i := int(next.Add(1)) - 1
				if i >= len(batch) {
					return
				}
				results[i] = s.post(ctx, batch[i].Data)
			}
		}()
	}
	wg.Wait()

	settled := 0
	var failure error
	for i, r := range results {
		if r.retry() {
			if r.status == 0 {
				failure = r.err
			} else {
				failure = fmt.Errorf("meter answered %d: %v", r.status, r.err)
			}
			break
		}
		if r.status >= 300 {
			if err := s.dead.Add(batch[i].Data, r.status, r.err); err != nil {
				failure = fmt.Errorf("dead letter: %w", err)
				break
			}
			s.stats.deadLettered.Add(1)
		} else {
			s.stats.sent.Add(1)
			if r.status == http.StatusOK {
				// the API had it already: a resend after a crash or a timeout
				s.stats.duplicates.Add(1)
			}
		}
		settled = i + 1
	}
	if settled > 0 {
		if err := s.q.Ack(batch[settled-1].Seq); err != nil {
			s.stats.setError(err)
			return settled, err
		}
	}
	if failure != nil {
		s.stats.setError(failure)
		return settled, failure
	}
	return settled, nil
}

func (s *Sender) post(ctx context.Context, data []byte) outcome {
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, s.url, bytes.NewReader(data))
	if err != nil {
		return outcome{err: err}
	}
	req.Header.Set("content-type", "application/json")
	req.Header.Set("x-api-key", s.key)
	req.Header.Set("user-agent", "meter-collector")
	res, err := s.client.Do(req)
	if err != nil {
		return outcome{err: err}
	}
	body, _ := io.ReadAll(io.LimitReader(res.Body, 4096))
	res.Body.Close()
	o := outcome{status: res.StatusCode}
	if res.StatusCode >= 400 {
		o.err = reasonOf(body)
	}
	return o
}

// reasonOf takes the message from the API's error body.
func reasonOf(body []byte) error {
	var b struct {
		Message any `json:"message"`
	}
	if json.Unmarshal(body, &b) == nil && b.Message != nil {
		return fmt.Errorf("%v", b.Message)
	}
	return fmt.Errorf("%s", bytes.TrimSpace(body))
}

// DeadLetter is a file of events Meter refused, one JSON line each, with
// the status and the reason. Nothing in it is sent again by itself; fix the
// cause, then send the events again (see the README).
type DeadLetter struct {
	mu   sync.Mutex
	path string
}

func NewDeadLetter(dir string) *DeadLetter {
	return &DeadLetter{path: filepath.Join(dir, "dead-letter.jsonl")}
}

func (d *DeadLetter) Add(event []byte, status int, reason error) error {
	line := struct {
		At     time.Time       `json:"at"`
		Status int             `json:"status"`
		Reason string          `json:"reason"`
		Event  json.RawMessage `json:"event"`
	}{time.Now().UTC(), status, fmt.Sprint(reason), event}
	b, err := json.Marshal(line)
	if err != nil {
		return err
	}
	d.mu.Lock()
	defer d.mu.Unlock()
	f, err := os.OpenFile(d.path, os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o600)
	if err != nil {
		return err
	}
	if _, err := f.Write(append(b, '\n')); err != nil {
		f.Close()
		return err
	}
	if err := f.Sync(); err != nil {
		f.Close()
		return err
	}
	return f.Close()
}
