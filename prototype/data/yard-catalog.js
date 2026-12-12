// Loaded before Three.js so the picker works during startup.
window.YARD_CATALOG = [
  { id: 2, name: 'Small house', area: '67 m²', minutes: 5, pace: 'Quick' },
  { id: 1, name: 'Medium house', area: '116 m²', minutes: 10, pace: 'Medium' },
  { id: 0, name: 'Big house', area: '270 m²', minutes: 20, pace: 'Long' },
  { id: 3, name: 'Stadium', area: '8510 m²', minutes: null },
].map(yard => {
  const duration = yard.minutes ? `${yard.minutes} min` : 'endless';
  const menu = yard.minutes ? `${yard.pace} · about ${duration}` : 'Endless · hours of grass';
  return { ...yard, duration, menu };
});
