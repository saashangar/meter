// The Meter collector runs next to your agent. Your app posts each event to
// it on localhost and gets 202 at once; the collector keeps the event on
// disk and sends it on to Meter's ingest in batches. If Meter is down, the
// collector falls behind and catches up. Your agent never waits on Meter.
//
//	collector              run, configured from the environment
//	collector healthcheck  exit 0 when the collector on COLLECTOR_LISTEN answers
package main

import (
	"context"
	"fmt"
	"log/slog"
	"net"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"
)

// drainTimeout bounds the last flush on shutdown; what is left stays queued.
const drainTimeout = 10 * time.Second

func main() {
	log := slog.New(slog.NewJSONHandler(os.Stderr, nil))
	if len(os.Args) > 1 && os.Args[1] == "healthcheck" {
		os.Exit(healthcheck())
	}
	if len(os.Args) > 1 {
		fmt.Fprintln(os.Stderr, "usage: collector [healthcheck]")
		os.Exit(2)
	}
	cfg, err := LoadConfig(os.Getenv)
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
	if err := run(cfg, log); err != nil {
		log.Error("stopped", "err", err)
		os.Exit(1)
	}
}

func run(cfg Config, log *slog.Logger) error {
	q, err := OpenQueue(cfg.DataDir, cfg.QueueMax)
	if err != nil {
		return fmt.Errorf("open the queue in %s: %w", cfg.DataDir, err)
	}
	defer q.Close()
	stats := &Stats{}
	sender := NewSender(cfg, q, NewDeadLetter(cfg.DataDir), stats)

	ln, err := net.Listen("tcp", cfg.Listen)
	if err != nil {
		return err
	}
	srv := &http.Server{
		Handler:           NewHandler(q, stats, log),
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       10 * time.Second,
		// longer than a client keeps a connection for reuse, so the client
		// is the one that closes it, never mid-reuse
		IdleTimeout: 2 * time.Minute,
	}
	log.Info("collector started", "config", cfg, "queued", q.Len())

	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()
	serveErr := make(chan error, 1)
	go func() { serveErr <- srv.Serve(ln) }()
	sending := make(chan struct{})
	go func() {
		sender.Run(ctx)
		close(sending)
	}()
	go func() {
		t := time.NewTicker(time.Second)
		defer t.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-t.C:
				if err := q.Sync(); err != nil {
					log.Error("sync the queue", "err", err)
				}
			}
		}
	}()

	select {
	case <-ctx.Done():
	case err := <-serveErr:
		stop()
		<-sending
		return err
	}

	// stop taking events, then send what is queued, for a while
	log.Info("shutting down: flushing the queue", "queued", q.Len())
	shut, cancel := context.WithTimeout(context.Background(), drainTimeout)
	defer cancel()
	srv.Shutdown(shut)
	<-sending
	if err := sender.Drain(shut); err != nil {
		log.Warn("left events queued for the next start", "queued", q.Len(), "err", err)
	}
	if err := q.Sync(); err != nil {
		return err
	}
	log.Info("stopped", "stats", stats.View(q))
	return nil
}

func healthcheck() int {
	listen := os.Getenv("COLLECTOR_LISTEN")
	host, port, err := net.SplitHostPort(listen)
	if err != nil {
		fmt.Fprintln(os.Stderr, "COLLECTOR_LISTEN must be host:port")
		return 1
	}
	if ip := net.ParseIP(host); host == "" || (ip != nil && ip.IsUnspecified()) {
		host = "127.0.0.1"
	}
	c := &http.Client{Timeout: 2 * time.Second}
	res, err := c.Get("http://" + net.JoinHostPort(host, port) + "/healthz")
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		return 1
	}
	res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return 1
	}
	return 0
}
