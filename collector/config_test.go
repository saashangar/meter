package main

import (
	"bytes"
	"fmt"
	"log/slog"
	"strings"
	"testing"
)

func env(over map[string]string) func(string) string {
	base := map[string]string{
		"METER_URL":            "https://meter.example.com/api/v1/",
		"METER_API_KEY":        "mk_live_do_not_print",
		"COLLECTOR_LISTEN":     "127.0.0.1:8787",
		"COLLECTOR_DATA_DIR":   "/var/lib/collector",
		"COLLECTOR_QUEUE_MAX":  "100000",
		"COLLECTOR_BATCH_SIZE": "100",
		"COLLECTOR_BATCH_AGE":  "2s",
		"COLLECTOR_RETRY_MIN":  "500ms",
		"COLLECTOR_RETRY_MAX":  "1m",
	}
	for k, v := range over {
		base[k] = v
	}
	return func(k string) string { return base[k] }
}

func TestConfigReadsEveryValue(t *testing.T) {
	c, err := LoadConfig(env(nil))
	if err != nil {
		t.Fatal(err)
	}
	if c.MeterURL != "https://meter.example.com/api/v1" || c.BatchSize != 100 || c.RetryMax.Seconds() != 60 {
		t.Fatalf("%+v", c)
	}
}

func TestConfigRefusesToStartWithoutEveryValue(t *testing.T) {
	for _, key := range configKeys {
		_, err := LoadConfig(env(map[string]string{key: ""}))
		if err == nil || !strings.Contains(err.Error(), key+" is not set") {
			t.Fatalf("%s missing: %v", key, err)
		}
	}
	// all missing: every one named at once
	_, err := LoadConfig(func(string) string { return "" })
	for _, key := range configKeys {
		if !strings.Contains(err.Error(), key) {
			t.Fatalf("%s not named in %v", key, err)
		}
	}
}

func TestConfigRefusesBadValues(t *testing.T) {
	for _, bad := range []map[string]string{
		{"METER_URL": "ftp://meter.example.com"},
		{"METER_URL": "https://user:pw@meter.example.com/api/v1"},
		{"COLLECTOR_LISTEN": "8787"},
		{"COLLECTOR_QUEUE_MAX": "0"},
		{"COLLECTOR_QUEUE_MAX": "lots"},
		{"COLLECTOR_BATCH_SIZE": "5000"},
		{"COLLECTOR_BATCH_AGE": "2"},
		{"COLLECTOR_RETRY_MIN": "-1s"},
		{"COLLECTOR_RETRY_MIN": "2m", "COLLECTOR_RETRY_MAX": "1m"},
	} {
		if _, err := LoadConfig(env(bad)); err == nil {
			t.Fatalf("accepted %v", bad)
		}
	}
}

func TestTheKeyIsNeverLogged(t *testing.T) {
	c, _ := LoadConfig(env(nil))
	var buf bytes.Buffer
	slog.New(slog.NewJSONHandler(&buf, nil)).Info("started", "config", c)
	slog.New(slog.NewTextHandler(&buf, nil)).Info("started", "config", c)
	buf.WriteString(fmt.Sprint(c) + fmt.Sprintf("%v %+v %s", c, c, c))
	if strings.Contains(buf.String(), "do_not_print") {
		t.Fatalf("the key leaked: %s", buf.String())
	}
	if !strings.Contains(buf.String(), "meter.example.com") {
		t.Fatalf("the rest should show: %s", buf.String())
	}
}
