// node --test reporter: one JSON line per test (file, name, ok, duration, error). Used by tools/test-report.mjs.
export default async function* reporter(source) {
  for await (const ev of source) {
    if (ev.type !== "test:pass" && ev.type !== "test:fail") continue;
    const d = ev.data;
    if (!d.file || d.details?.type === "suite") continue;
    yield `${JSON.stringify({ file: d.file, name: d.name, nesting: d.nesting, ok: ev.type === "test:pass", skip: !!d.skip,
      ms: Math.round(d.details?.duration_ms || 0), error: ev.type === "test:fail" ? String(d.details?.error?.cause?.message || d.details?.error?.message || d.details?.error || "").slice(0, 400) : undefined })}\n`;
  }
}
