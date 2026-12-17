package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"sync"
	"sync/atomic"
	"time"
)

// Stats are the counters /stats shows. They count since the collector started.
type Stats struct {
	received     atomic.Uint64
	rejected     atomic.Uint64
	sent         atomic.Uint64
	duplicates   atomic.Uint64
	deadLettered atomic.Uint64
	retries      atomic.Uint64
	mu           sync.Mutex
	lastError    string
	lastErrorAt  time.Time
}

func (s *Stats) setError(err error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.lastError = err.Error()
	s.lastErrorAt = time.Now().UTC()
}

// StatsView is the /stats body.
type StatsView struct {
	Queued       int     `json:"queued"`
	OldestSecs   float64 `json:"oldest_seconds"`
	Received     uint64  `json:"received"`
	Rejected     uint64  `json:"rejected"`
	Sent         uint64  `json:"sent"`
	Duplicates   uint64  `json:"duplicates"`
	Dropped      uint64  `json:"dropped"`
	DeadLettered uint64  `json:"dead_lettered"`
	Retries      uint64  `json:"retries"`
	LastError    string  `json:"last_error,omitempty"`
	LastErrorAt  string  `json:"last_error_at,omitempty"`
}

func (s *Stats) View(q *Queue) StatsView {
	v := StatsView{
		Queued:       q.Len(),
		Received:     s.received.Load(),
		Rejected:     s.rejected.Load(),
		Sent:         s.sent.Load(),
		Duplicates:   s.duplicates.Load(),
		Dropped:      q.Dropped(),
		DeadLettered: s.deadLettered.Load(),
		Retries:      s.retries.Load(),
	}
	if oldest := q.Oldest(); !oldest.IsZero() {
		v.OldestSecs = time.Since(oldest).Seconds()
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	v.LastError = s.lastError
	if !s.lastErrorAt.IsZero() {
		v.LastErrorAt = s.lastErrorAt.Format(time.RFC3339)
	}
	return v
}

// maxEvent is the largest event body the intake takes.
const maxEvent = 64 << 10

// NewHandler serves the intake on POST /events, and /healthz and /stats.
func NewHandler(q *Queue, stats *Stats, log *slog.Logger) http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("POST /events", func(w http.ResponseWriter, r *http.Request) {
		body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, maxEvent))
		if err != nil {
			stats.rejected.Add(1)
			var tooBig *http.MaxBytesError
			if errors.As(err, &tooBig) {
				answer(w, http.StatusRequestEntityTooLarge, "An event is at most 64 KiB")
				return
			}
			answer(w, http.StatusBadRequest, "Could not read the body")
			return
		}
		event, problem := checkEvent(body)
		if problem != "" {
			stats.rejected.Add(1)
			answer(w, http.StatusBadRequest, problem)
			return
		}
		dropped, err := q.Append(event)
		if dropped > 0 {
			log.Warn("queue full: dropped the oldest events", "dropped", dropped, "dropped_total", q.Dropped())
		}
		if err != nil {
			// the disk said no; the agent still isn't kept waiting
			stats.setError(err)
			log.Error("could not queue an event", "err", err)
			answer(w, http.StatusServiceUnavailable, "Could not queue the event")
			return
		}
		stats.received.Add(1)
		w.Header().Set("content-type", "application/json")
		w.WriteHeader(http.StatusAccepted)
		w.Write([]byte(`{"queued":true}`))
	})
	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, r *http.Request) {
		w.Write([]byte("ok\n"))
	})
	mux.HandleFunc("GET /stats", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("content-type", "application/json")
		json.NewEncoder(w).Encode(stats.View(q))
	})
	return mux
}

// checkEvent takes one JSON object with a non-empty string event_id, the
// field the API uses to count a resent event once. Everything else is the
// API's to judge: what it refuses goes to the dead letter with its reason.
// The event is stored compacted, on one line.
func checkEvent(body []byte) ([]byte, string) {
	var fields map[string]json.RawMessage
	if err := json.Unmarshal(body, &fields); err != nil {
		return nil, "The body must be one JSON object: the event, as POST /api/v1/usage takes it"
	}
	var id string
	if raw, ok := fields["event_id"]; !ok || json.Unmarshal(raw, &id) != nil || id == "" {
		return nil, "event_id is required: it is how Meter counts a resent event once"
	}
	var out bytes.Buffer
	if err := json.Compact(&out, body); err != nil {
		return nil, "The body must be one JSON object"
	}
	return out.Bytes(), ""
}

func answer(w http.ResponseWriter, status int, message string) {
	w.Header().Set("content-type", "application/json")
	w.WriteHeader(status)
	json.NewEncoder(w).Encode(map[string]string{"message": message})
}
