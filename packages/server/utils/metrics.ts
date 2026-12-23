/* 进程内运行指标（/metrics 输出 Prometheus 文本格式，不引入额外依赖） */

interface LabeledCounter {
    [key: string]: number;
}

const state = {
    startedAt: Date.now(),
    httpRequests: {} as LabeledCounter,
    httpDurationMsSum: 0,
    httpErrors: 0,
    generations: 0,
    generationErrors: 0,
    generationDurationMsSum: 0,
    generationByType: {} as LabeledCounter,
    alertsRecorded: 0,
};

export const observeHttp = (method: string, status: number, ms: number) => {
    const key = `${String(method || "GET").toUpperCase()}|${status}`;
    state.httpRequests[key] = (state.httpRequests[key] || 0) + 1;
    state.httpDurationMsSum += Number.isFinite(ms) ? ms : 0;
    if (status >= 500) state.httpErrors += 1;
};

export const observeGeneration = (
    type: string,
    ms: number,
    ok: boolean = true
) => {
    state.generations += 1;
    if (!ok) state.generationErrors += 1;
    const key = String(type || "unknown");
    state.generationByType[key] = (state.generationByType[key] || 0) + 1;
    if (Number.isFinite(ms)) state.generationDurationMsSum += ms;
};

export const observeAlert = () => {
    state.alertsRecorded += 1;
};

export const resetMetricsForTest = () => {
    state.httpRequests = {};
    state.httpDurationMsSum = 0;
    state.httpErrors = 0;
    state.generations = 0;
    state.generationErrors = 0;
    state.generationDurationMsSum = 0;
    state.generationByType = {};
    state.alertsRecorded = 0;
};

const escapeLabel = (value: string) =>
    String(value).replace(/\\/g, "\\\\").replace(/"/g, '\\"');

/** 输出 Prometheus 文本格式 */
export const renderMetrics = (): string => {
    const lines: string[] = [];
    const mem = process.memoryUsage();
    const uptime = process.uptime();

    lines.push("# HELP codepilot_uptime_seconds Process uptime in seconds");
    lines.push("# TYPE codepilot_uptime_seconds gauge");
    lines.push(`codepilot_uptime_seconds ${uptime.toFixed(3)}`);

    lines.push("# HELP codepilot_memory_rss_bytes Resident set size in bytes");
    lines.push("# TYPE codepilot_memory_rss_bytes gauge");
    lines.push(`codepilot_memory_rss_bytes ${mem.rss}`);

    lines.push("# HELP codepilot_http_requests_total HTTP requests by method and status");
    lines.push("# TYPE codepilot_http_requests_total counter");
    Object.keys(state.httpRequests)
        .sort()
        .forEach((key) => {
            const [method, status] = key.split("|");
            lines.push(
                `codepilot_http_requests_total{method="${escapeLabel(
                    method
                )}",status="${escapeLabel(status)}"} ${state.httpRequests[key]}`
            );
        });

    lines.push("# HELP codepilot_http_request_duration_ms_sum Sum of HTTP request durations");
    lines.push("# TYPE codepilot_http_request_duration_ms_sum counter");
    lines.push(`codepilot_http_request_duration_ms_sum ${Math.round(state.httpDurationMsSum)}`);

    lines.push("# HELP codepilot_http_errors_total HTTP 5xx responses");
    lines.push("# TYPE codepilot_http_errors_total counter");
    lines.push(`codepilot_http_errors_total ${state.httpErrors}`);

    lines.push("# HELP codepilot_model_generations_total Model generations");
    lines.push("# TYPE codepilot_model_generations_total counter");
    Object.keys(state.generationByType)
        .sort()
        .forEach((type) => {
            lines.push(
                `codepilot_model_generations_total{type="${escapeLabel(
                    type
                )}"} ${state.generationByType[type]}`
            );
        });
    lines.push(`codepilot_model_generations_total ${state.generations}`);

    lines.push("# HELP codepilot_model_generation_errors_total Failed model generations");
    lines.push("# TYPE codepilot_model_generation_errors_total counter");
    lines.push(`codepilot_model_generation_errors_total ${state.generationErrors}`);

    lines.push("# HELP codepilot_model_generation_duration_ms_sum Sum of model generation durations");
    lines.push("# TYPE codepilot_model_generation_duration_ms_sum counter");
    lines.push(
        `codepilot_model_generation_duration_ms_sum ${Math.round(
            state.generationDurationMsSum
        )}`
    );

    lines.push("# HELP codepilot_alerts_total Sensitive-question alerts recorded");
    lines.push("# TYPE codepilot_alerts_total counter");
    lines.push(`codepilot_alerts_total ${state.alertsRecorded}`);
    lines.push(`codepilot_process_start_time_seconds ${Math.floor(state.startedAt / 1000)}`);

    return lines.join("\n") + "\n";
};
