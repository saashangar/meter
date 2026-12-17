package main

import (
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func testServer(t *testing.T, max int) (*httptest.Server, *Queue, *Stats) {
	t.Helper()
	q := mustOpen(t, t.TempDir(), max)
	t.Cleanup(func() { q.Close() })
	stats := &Stats{}
	srv := httptest.NewServer(NewHandler(q, stats, slog.New(slog.NewTextHandler(io.Discard, nil))))
	t.Cleanup(srv.Close)
	return srv, q, stats
}

func post(t *testing.T, url, body string) (int, string) {
	t.Helper()
	res, err := http.Post(url+"/events", "application/json", strings.NewReader(body))
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	b, _ := io.ReadAll(res.Body)
	return res.StatusCode, string(b)
}

func TestIntakeQueuesAndAnswers202(t *testing.T) {
	srv, q, _ := testServer(t, 10)
	code, body := post(t, srv.URL, "{\n  \"event_id\": \"call-1\",\n  \"eventType\": \"COMPUTE\",\n  \"units\": 4.2\n}")
	if code != 202 || body != `{"queued":true}` {
		t.Fatalf("%d %s", code, body)
	}
	if got := string(q.Peek(1)[0].Data); got != `{"event_id":"call-1","eventType":"COMPUTE","units":4.2}` {
		t.Fatalf("stored %s", got)
	}
}

func TestIntakeRefusesWhatCannotBeCountedOnce(t *testing.T) {
	srv, q, stats := testServer(t, 10)
	for body, want := range map[string]int{
		`not json`:               400,
		`[{"event_id":"a"}]`:     400,
		`{"units":1}`:            400,
		`{"event_id":""}`:        400,
		`{"event_id":7}`:         400,
		`{"event_id":"a"} extra`: 400,
	} {
		if code, _ := post(t, srv.URL, body); code != want {
			t.Fatalf("%q: %d", body, code)
		}
	}
	big := `{"event_id":"a","pad":"` + strings.Repeat("x", maxEvent) + `"}`
	if code, _ := post(t, srv.URL, big); code != 413 {
		t.Fatalf("big: %d", code)
	}
	if q.Len() != 0 || stats.rejected.Load() != 7 {
		t.Fatalf("queued %d rejected %d", q.Len(), stats.rejected.Load())
	}
}

func TestIntakeNeverBlocksWhenFull(t *testing.T) {
	srv, q, _ := testServer(t, 3)
	for i := 0; i < 10; i++ {
		if code, _ := post(t, srv.URL, string(ev(i))); code != 202 {
			t.Fatalf("event %d: %d", i, code)
		}
	}
	if q.Len() != 3 || q.Dropped() != 7 {
		t.Fatalf("queued %d dropped %d", q.Len(), q.Dropped())
	}
}

func TestHealthAndStats(t *testing.T) {
	srv, _, _ := testServer(t, 3)
	for i := 0; i < 5; i++ {
		post(t, srv.URL, string(ev(i)))
	}
	res, _ := http.Get(srv.URL + "/healthz")
	if res.StatusCode != 200 {
		t.Fatalf("healthz %d", res.StatusCode)
	}
	res, _ = http.Get(srv.URL + "/stats")
	var v StatsView
	json.NewDecoder(res.Body).Decode(&v)
	if v.Queued != 3 || v.Received != 5 || v.Dropped != 2 || v.OldestSecs < 0 {
		t.Fatalf("%+v", v)
	}
	if res, _ := http.Get(srv.URL + "/events"); res.StatusCode != http.StatusMethodNotAllowed {
		t.Fatalf("GET /events: %d", res.StatusCode)
	}
}
