export function ordersClosed(now = Date.now()) {
  return now >= Date.parse("2026-12-23T00:00:00-03:00");
}
