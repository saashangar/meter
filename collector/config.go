package main

import (
	"fmt"
	"log/slog"
	"net"
	"net/url"
	"strconv"
	"strings"
	"time"
)

// Config comes from the environment only. Every value is required: a
// missing or malformed one stops the collector before it starts, with every
// problem listed at once. Nothing falls back to a default.
type Config struct {
	// MeterURL is the API base, ending in /api/v1.
	MeterURL string
	// APIKey is the customer's key, sent as x-api-key. Never logged.
	APIKey    string
	Listen    string
	DataDir   string
	QueueMax  int
	BatchSize int
	BatchAge  time.Duration
	RetryMin  time.Duration
	RetryMax  time.Duration
}

// The variables, in the order the README lists them.
var configKeys = []string{
	"METER_URL",
	"METER_API_KEY",
	"COLLECTOR_LISTEN",
	"COLLECTOR_DATA_DIR",
	"COLLECTOR_QUEUE_MAX",
	"COLLECTOR_BATCH_SIZE",
	"COLLECTOR_BATCH_AGE",
	"COLLECTOR_RETRY_MIN",
	"COLLECTOR_RETRY_MAX",
}

// maxBatch keeps one flush to a size the API answers quickly.
const maxBatch = 1000

// LoadConfig reads the configuration through get (os.Getenv in the binary).
func LoadConfig(get func(string) string) (Config, error) {
	var c Config
	var problems []string
	need := func(key string) string {
		v := strings.TrimSpace(get(key))
		if v == "" {
			problems = append(problems, key+" is not set")
		}
		return v
	}
	positive := func(key string, max int) int {
		v := need(key)
		if v == "" {
			return 0
		}
		n, err := strconv.Atoi(v)
		if err != nil || n <= 0 || n > max {
			problems = append(problems, fmt.Sprintf("%s must be a whole number from 1 to %d, not %q", key, max, v))
		}
		return n
	}
	duration := func(key string) time.Duration {
		v := need(key)
		if v == "" {
			return 0
		}
		d, err := time.ParseDuration(v)
		if err != nil || d <= 0 {
			problems = append(problems, fmt.Sprintf("%s must be a duration such as 2s or 500ms, not %q", key, v))
		}
		return d
	}

	c.MeterURL = strings.TrimRight(need("METER_URL"), "/")
	if c.MeterURL != "" {
		u, err := url.Parse(c.MeterURL)
		if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" {
			problems = append(problems, "METER_URL must be an http or https URL, such as https://meter.example.com/api/v1")
		} else if u.User != nil {
			problems = append(problems, "METER_URL must not carry credentials; the key goes in METER_API_KEY")
		}
	}
	c.APIKey = need("METER_API_KEY")
	c.Listen = need("COLLECTOR_LISTEN")
	if c.Listen != "" {
		if _, port, err := net.SplitHostPort(c.Listen); err != nil || port == "" {
			problems = append(problems, fmt.Sprintf("COLLECTOR_LISTEN must be host:port, such as 127.0.0.1:8787, not %q", c.Listen))
		}
	}
	c.DataDir = need("COLLECTOR_DATA_DIR")
	c.QueueMax = positive("COLLECTOR_QUEUE_MAX", 10_000_000)
	c.BatchSize = positive("COLLECTOR_BATCH_SIZE", maxBatch)
	c.BatchAge = duration("COLLECTOR_BATCH_AGE")
	c.RetryMin = duration("COLLECTOR_RETRY_MIN")
	c.RetryMax = duration("COLLECTOR_RETRY_MAX")
	if c.RetryMin > 0 && c.RetryMax > 0 && c.RetryMin > c.RetryMax {
		problems = append(problems, "COLLECTOR_RETRY_MIN must not be more than COLLECTOR_RETRY_MAX")
	}
	if len(problems) > 0 {
		return Config{}, fmt.Errorf("the collector will not start:\n  %s", strings.Join(problems, "\n  "))
	}
	return c, nil
}

// LogValue keeps the key out of every log line.
func (c Config) LogValue() slog.Value {
	return slog.GroupValue(
		slog.String("meter_url", c.MeterURL),
		slog.String("api_key", "[set]"),
		slog.String("listen", c.Listen),
		slog.String("data_dir", c.DataDir),
		slog.Int("queue_max", c.QueueMax),
		slog.Int("batch_size", c.BatchSize),
		slog.Duration("batch_age", c.BatchAge),
		slog.Duration("retry_min", c.RetryMin),
		slog.Duration("retry_max", c.RetryMax),
	)
}

// String keeps the key out of fmt too.
func (c Config) String() string { return c.LogValue().String() }
