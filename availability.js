// Merge all sources, then subtract internal reservations and blocks for occupancy reporting.
export function externalRanges(db, internal) {
  const external = db
    .prepare(
      'SELECT stay AS stayId,start,end FROM external_nights e JOIN calendar_sources s ON e.source=s.id ORDER BY stay,start,end',
    )
    .all();
  const merged = [];
  for (const r of external) {
    const prev = merged.at(-1);
    if (prev && prev.stayId === r.stayId && prev.end >= r.start) {
      if (r.end > prev.end) prev.end = r.end;
    } else merged.push({ ...r });
  }
  return merged.flatMap((r) => {
    let parts = [r];
    for (const b of internal) {
      if (b.stayId !== r.stayId || b.cancelled || b.end <= r.start || b.start >= r.end) continue;
      parts = parts.flatMap((p) =>
        b.end <= p.start || b.start >= p.end
          ? [p]
          : [
              ...(p.start < b.start ? [{ ...p, end: b.start }] : []),
              ...(b.end < p.end ? [{ ...p, start: b.end }] : []),
            ],
      );
    }
    return parts.map((p) => ({
      ...p,
      external: true,
      id: 'ical-' + p.stayId + '-' + p.start,
      user: null,
      cancelled: 0,
    }));
  });
}
