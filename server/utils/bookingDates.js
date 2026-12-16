export function bookingDates() {
    const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' });
    const day = new Date(today + 'T00:00:00Z');
    const dates = [];
    for (let i = 0; i < 14; i++, day.setUTCDate(day.getUTCDate() + 1)) {
        if (day.getUTCDay() === 0) continue;
        dates.push({
            date: day.toISOString().slice(0, 10),
            display: day.toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })
        });
    }
    return dates;
}
