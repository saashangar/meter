package main

import (
	"bufio"
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

// meter is a stand-in for the ingest: it answers what answerFor says and
// remembers each event_id it took, the way the API's idempotency does.
type meter struct {
	mu        sync.Mutex
	seen      map[string]int
	keys      map[string]int
	answerFor func(id string, n int) int
	calls     atomic.Int64
}

func newMeter(answer func(id string, n int) int) (*meter, *httptest.Server) {
	m := &meter{seen: map[string]int{}, keys: map[string]int{}, answerFor: answer}
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		m.calls.Add(1)
		body, _ := io.ReadAll(r.Body)
		var e struct {
			ID string `json:"event_id"`
		}
		json.Unmarshal(body, &e)
		m.mu.Lock()
		m.keys[r.Header.Get("x-api-key")]++
		n := m.seen[e.ID]
		code := m.answerFor(e.ID, n)
		if code == 201 && n > 0 {
			code = 200 // already counted
		}
		if code < 300 {
			m.seen[e.ID]++
		}
		m.mu.Unlock()
		w.WriteHeader(code)
		if code >= 400 {
			w.Write([]byte(`{"success":false,"message":"eventType must be one of the following values: API_CALL"}`))
		}
	}))
	return m, srv
}

func (m *meter) counted() int {
	m.mu.Lock()
	defer m.mu.Unlock()
	return len(m.seen)
}

func testSender(t *testing.T, url string, size int) (*Sender, *Queue, string) {
	t.Helper()
	dir := t.TempDir()
	q := mustOpen(t, dir, 10_000)
	t.Cleanup(func() { q.Close() })
	cfg := Config{MeterURL: url, APIKey: "secret-key", BatchSize: size, BatchAge: 50 * time.Millisecond, RetryMin: time.Millisecond, RetryMax: 4 * time.Millisecond}
	s := NewSender(cfg, q, NewDeadLetter(dir), &Stats{})
	return s, q, dir
}

func fill(q *Queue, n int) {
	for i := 0; i < n; i++ {
		q.Append(ev(i))
	}
}

func TestSendsABatchWithTheKeyAndAcksIt(t *testing.T) {
	m, srv := newMeter(func(string, int) int { return 201 })
	defer srv.Close()
	s, q, _ := testSender(t, srv.URL, 10)
	fill(q, 25)
	n, err := s.flush(context.Background())
	if err != nil || n != 10 || q.Len() != 15 {
		t.Fatalf("flush: %d %v, left %d", n, err, q.Len())
	}
	if m.keys["secret-key"] != 10 || len(m.keys) != 1 {
		t.Fatalf("keys: %v", m.keys)
	}
	if s.stats.sent.Load() != 10 {
		t.Fatalf("sent %d", s.stats.sent.Load())
	}
}

func TestBatchesOnSizeAndOnAge(t *testing.T) {
	m, srv := newMeter(func(string, int) int { return 201 })
	defer srv.Close()
	s, q, _ := testSender(t, srv.URL, 5)
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	go s.Run(ctx)

	// five fill a batch: sent at once, long before the age
	fill(q, 5)
	waitFor(t, func() bool { return m.counted() == 5 })
	// two wait for the age
	q.Append(ev(100))
	q.Append(ev(101))
	time.Sleep(15 * time.Millisecond)
	if m.counted() != 5 {
		t.Fatalf("sent before the batch age: %d", m.counted())
	}
	waitFor(t, func() bool { return m.counted() == 7 })
}

func TestRetriesWithBackoffAndCountsResendsOnce(t *testing.T) {
	var fail atomic.Bool
	fail.Store(true)
	m, srv := newMeter(func(id string, n int) int {
		if fail.Load() {
			return 503
		}
		return 201
	})
	defer srv.Close()
	s, q, _ := testSender(t, srv.URL, 10)
	var waits []time.Duration
	var mu sync.Mutex
	s.sleep = func(ctx context.Context, d time.Duration) error {
		mu.Lock()
		waits = append(waits, d)
		if len(waits) == 3 {
			fail.Store(false)
		}
		mu.Unlock()
		return nil
	}
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	fill(q, 30)
	go s.Run(ctx)
	waitFor(t, func() bool { return q.Len() == 0 })
	if m.counted() != 30 {
		t.Fatalf("counted %d", m.counted())
	}
	mu.Lock()
	defer mu.Unlock()
	if len(waits) != 3 || waits[0] > waits[2]*2 {
		t.Fatalf("waits %v", waits)
	}
	if s.stats.retries.Load() != 3 || !strings.Contains(s.stats.View(q).LastError, "503") {
		t.Fatalf("stats %+v", s.stats.View(q))
	}
}

func TestPartFailureResendsTheRestAndTheAPICountsOnce(t *testing.T) {
	// the 4th event fails once: the first three settle, the rest go again
	var failed atomic.Bool
	m, srv := newMeter(func(id string, n int) int {
		if id == "e3" && failed.CompareAndSwap(false, true) {
			return 502
		}
		return 201
	})
	defer srv.Close()
	s, q, _ := testSender(t, srv.URL, 10)
	fill(q, 10)
	n, err := s.flush(context.Background())
	if err == nil || n != 3 || q.Len() != 7 {
		t.Fatalf("first flush: %d %v left %d", n, err, q.Len())
	}
	if _, err := s.flush(context.Background()); err != nil || q.Len() != 0 {
		t.Fatalf("second flush: %v left %d", err, q.Len())
	}
	if m.counted() != 10 {
		t.Fatalf("counted %d", m.counted())
	}
	if s.stats.duplicates.Load() == 0 {
		t.Fatal("events after the failure were sent twice and should show as duplicates")
	}
}

func TestA4xxGoesToTheDeadLetterAndIsNeverRetried(t *testing.T) {
	m, srv := newMeter(func(id string, n int) int {
		if id == "e2" {
			return 422
		}
		return 201
	})
	defer srv.Close()
	s, q, dir := testSender(t, srv.URL, 10)
	fill(q, 5)
	if _, err := s.flush(context.Background()); err != nil {
		t.Fatal(err)
	}
	if q.Len() != 0 || m.counted() != 4 || s.stats.deadLettered.Load() != 1 {
		t.Fatalf("left %d counted %d dead %d", q.Len(), m.counted(), s.stats.deadLettered.Load())
	}
	calls := m.calls.Load()
	s.flush(context.Background())
	if m.calls.Load() != calls {
		t.Fatal("a dead-lettered event was sent again")
	}
	f, _ := os.Open(filepath.Join(dir, "dead-letter.jsonl"))
	defer f.Close()
	sc := bufio.NewScanner(f)
	var lines []map[string]any
	for sc.Scan() {
		var l map[string]any
		json.Unmarshal(sc.Bytes(), &l)
		lines = append(lines, l)
	}
	if len(lines) != 1 || lines[0]["status"].(float64) != 422 ||
		lines[0]["reason"] != "eventType must be one of the following values: API_CALL" ||
		lines[0]["event"].(map[string]any)["event_id"] != "e2" {
		t.Fatalf("dead letter: %v", lines)
	}
}

func TestTooManyRequestsAndTimeoutsAreRetried(t *testing.T) {
	for _, code := range []int{408, 429} {
		var first atomic.Bool
		_, srv := newMeter(func(string, int) int {
			if first.CompareAndSwap(false, true) {
				return code
			}
			return 201
		})
		s, q, _ := testSender(t, srv.URL, 1)
		fill(q, 1)
		if _, err := s.flush(context.Background()); err == nil || q.Len() != 1 {
			t.Fatalf("%d: should wait and retry", code)
		}
		if _, err := s.flush(context.Background()); err != nil || q.Len() != 0 {
			t.Fatalf("%d: retry: %v", code, err)
		}
		if s.stats.deadLettered.Load() != 0 {
			t.Fatalf("%d went to the dead letter", code)
		}
		srv.Close()
	}
}

func TestMeterDownMeansFallingBehindNotLosing(t *testing.T) {
	s, q, _ := testSender(t, "http://127.0.0.1:1", 10) // nothing listens there
	fill(q, 20)
	if _, err := s.flush(context.Background()); err == nil {
		t.Fatal("expected a network error")
	}
	if q.Len() != 20 {
		t.Fatalf("lost events: %d left", q.Len())
	}
}

func TestDrainSendsEverythingRegardlessOfAge(t *testing.T) {
	m, srv := newMeter(func(string, int) int { return 201 })
	defer srv.Close()
	s, q, _ := testSender(t, srv.URL, 4)
	s.age = time.Hour
	fill(q, 10)
	if err := s.Drain(context.Background()); err != nil || q.Len() != 0 || m.counted() != 10 {
		t.Fatalf("drain: %v left %d counted %d", err, q.Len(), m.counted())
	}
}

func TestBackoffDoublesWithJitterWithinBounds(t *testing.T) {
	for _, r := range []float64{0, 0.5, 0.999} {
		b := Backoff{Min: 100 * time.Millisecond, Max: time.Second, Rand: func() float64 { return r }}
		for attempt, full := range map[int]time.Duration{1: 100, 2: 200, 3: 400, 4: 800, 5: 1000, 30: 1000} {
			full *= time.Millisecond
			d := b.Delay(attempt)
			if d < full/2 || d > full {
				t.Fatalf("attempt %d rand %v: %v not in [%v, %v]", attempt, r, d, full/2, full)
			}
		}
	}
}

func waitFor(t *testing.T, ok func() bool) {
	t.Helper()
	end := time.Now().Add(5 * time.Second)
	for !ok() {
		if time.Now().After(end) {
			t.Fatal("timed out")
		}
		time.Sleep(5 * time.Millisecond)
	}
}
