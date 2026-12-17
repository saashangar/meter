package main

import (
	"context"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"sort"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

// BenchmarkIntake is what `make bench` runs: events posted to the collector
// over HTTP on loopback by many callers at once, with the queue on disk and
// the sender draining it to a stand-in for Meter. It reports events a second
// into the collector and the intake latency your app sees.
func BenchmarkIntake(b *testing.B) {
	// one caller: the latency a single agent process sees
	b.Run("callers=1", func(b *testing.B) { intake(b, 0) })
	// eight callers per CPU, all at once: throughput, and latency under a crowd
	b.Run("callers=8xCPU", func(b *testing.B) { intake(b, 8) })
}

func intake(b *testing.B, parallelism int) {
	meter := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		io.Copy(io.Discard, r.Body)
		w.WriteHeader(201)
	}))
	defer meter.Close()
	dir := b.TempDir()
	q, err := OpenQueue(dir, 10_000_000)
	if err != nil {
		b.Fatal(err)
	}
	defer q.Close()
	stats := &Stats{}
	cfg := Config{MeterURL: meter.URL, APIKey: "k", BatchSize: 500, BatchAge: 200 * time.Millisecond, RetryMin: 10 * time.Millisecond, RetryMax: time.Second}
	sender := NewSender(cfg, q, NewDeadLetter(dir), stats)
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	go sender.Run(ctx)
	srv := httptest.NewServer(NewHandler(q, stats, slog.New(slog.NewTextHandler(io.Discard, nil))))
	defer srv.Close()

	body := `{"event_id":"%s-%d","eventType":"COMPUTE","units":4.2,"outcome":"booked","duration_ms":252000,"cost_lines":[{"item":"telephony","units":4.2},{"item":"voice_model","units":4.2}]}`
	client := &http.Client{Transport: &http.Transport{MaxIdleConnsPerHost: 256}}
	var n atomic.Int64
	var mu sync.Mutex
	lat := make([]time.Duration, 0, b.N)
	b.ResetTimer()
	start := time.Now()
	run := func(next func() bool) {
		mine := make([]time.Duration, 0, 1024)
		for next() {
			i := n.Add(1)
			t := time.Now()
			res, err := client.Post(srv.URL+"/events", "application/json", strings.NewReader(fmt.Sprintf(body, b.Name(), i)))
			if err != nil {
				b.Error(err)
				return
			}
			io.Copy(io.Discard, res.Body)
			res.Body.Close()
			if res.StatusCode != 202 {
				b.Errorf("status %d", res.StatusCode)
				return
			}
			mine = append(mine, time.Since(t))
		}
		mu.Lock()
		lat = append(lat, mine...)
		mu.Unlock()
	}
	if parallelism == 0 {
		i := 0
		run(func() bool { i++; return i <= b.N })
	} else {
		b.SetParallelism(parallelism)
		b.RunParallel(func(pb *testing.PB) { run(pb.Next) })
	}
	elapsed := time.Since(start)
	b.StopTimer()
	sort.Slice(lat, func(i, j int) bool { return lat[i] < lat[j] })
	pct := func(p float64) float64 { return float64(lat[int(p*float64(len(lat)-1))].Microseconds()) }
	b.ReportMetric(float64(len(lat))/elapsed.Seconds(), "events/s")
	b.ReportMetric(pct(0.50), "p50-µs")
	b.ReportMetric(pct(0.95), "p95-µs")
	b.ReportMetric(pct(0.99), "p99-µs")
}
