import test from "node:test";
import assert from "node:assert/strict";

import {
    observeAlert,
    observeGeneration,
    observeHttp,
    renderMetrics,
    resetMetricsForTest,
} from "../utils/metrics";

test("renderMetrics 输出 Prometheus 文本并反映计数", () => {
    resetMetricsForTest();
    observeHttp("get", 200, 12);
    observeHttp("GET", 200, 8);
    observeHttp("POST", 500, 30);
    observeGeneration("ask-question", 1500, true);
    observeGeneration("explain-code", 900, false);
    observeGeneration("ask-question", 500, true);
    observeAlert();
    observeAlert();

    const text = renderMetrics();
    assert.ok(text.includes("# TYPE codepilot_http_requests_total counter"));
    assert.ok(text.includes('codepilot_http_requests_total{method="GET",status="200"} 2'));
    assert.ok(text.includes('codepilot_http_requests_total{method="POST",status="500"} 1'));
    assert.ok(text.includes("codepilot_http_request_duration_ms_sum 50"));
    assert.ok(text.includes("codepilot_http_errors_total 1"));
    assert.ok(text.includes('codepilot_model_generations_total{type="ask-question"} 2'));
    assert.ok(text.includes('codepilot_model_generations_total{type="explain-code"} 1'));
    assert.ok(text.includes("codepilot_model_generations_total 3"));
    assert.ok(text.includes("codepilot_model_generation_errors_total 1"));
    assert.ok(text.includes("codepilot_model_generation_duration_ms_sum 2900"));
    assert.ok(text.includes("codepilot_alerts_total 2"));
    assert.ok(text.includes("codepilot_uptime_seconds "));
    assert.ok(text.includes("codepilot_memory_rss_bytes "));
    assert.ok(text.includes("codepilot_process_start_time_seconds "));
    assert.ok(text.endsWith("\n"));
});

test("resetMetricsForTest 清空计数", () => {
    resetMetricsForTest();
    const text = renderMetrics();
    assert.ok(text.includes("codepilot_http_errors_total 0"));
    assert.ok(text.includes("codepilot_alerts_total 0"));
    assert.ok(!text.includes("codepilot_http_requests_total{"));
});
