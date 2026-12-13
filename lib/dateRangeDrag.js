/**
 * Enhances a Flatpickr range calendar so users can:
 *  1) Click a single day to select an individual date (from = to = that day), OR
 *  2) Click-and-drag across days (e.g. an entire week) to select a date range smoothly.
 */
export function enableCalendarDragRange(fp) {
  if (!fp || !fp.daysContainer) return;
  const container = fp.daysContainer;

  let isDragging = false;
  let didDrag = false;
  let startDate = null;
  let currentDate = null;

  const sameDay = (a, b) =>
    a && b &&
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate();

  const clearPreview = () => {
    container.querySelectorAll('.flatpickr-day').forEach(el => {
      el.classList.remove('startRange', 'endRange', 'inRange', 'selected');
    });
  };

  const paintPreview = (d1, d2) => {
    if (!d1 || !d2) return;
    const minT = Math.min(d1.getTime(), d2.getTime());
    const maxT = Math.max(d1.getTime(), d2.getTime());
    container.querySelectorAll('.flatpickr-day').forEach(el => {
      const dt = el.dateObj;
      if (!dt) return;
      const t = dt.getTime();
      el.classList.remove('startRange', 'endRange', 'inRange', 'selected');
      if (t === minT && t === maxT) {
        el.classList.add('selected', 'startRange', 'endRange');
      } else if (t === minT) {
        el.classList.add('selected', 'startRange');
      } else if (t === maxT) {
        el.classList.add('selected', 'endRange');
      } else if (t > minT && t < maxT) {
        el.classList.add('inRange');
      }
    });
  };

  const formatAltDisplay = (dates) => {
    if (!fp.altInput || !dates || !dates.length) return;
    if (dates.length === 1 || sameDay(dates[0], dates[1])) {
      fp.altInput.value = fp.formatDate(dates[0], fp.config.altFormat || 'M j, Y');
    }
  };

  container.addEventListener('mousedown', (e) => {
    const dayEl = e.target.closest('.flatpickr-day');
    if (!dayEl || dayEl.classList.contains('flatpickr-disabled') || !dayEl.dateObj) return;
    e.preventDefault(); // prevent text selection while dragging
    isDragging = true;
    didDrag = false;
    startDate = new Date(dayEl.dateObj.getTime());
    currentDate = new Date(dayEl.dateObj.getTime());
    clearPreview();
    paintPreview(startDate, currentDate);
  });

  container.addEventListener('mouseover', (e) => {
    if (!isDragging || !startDate) return;
    const dayEl = e.target.closest('.flatpickr-day');
    if (!dayEl || dayEl.classList.contains('flatpickr-disabled') || !dayEl.dateObj) return;
    currentDate = new Date(dayEl.dateObj.getTime());
    if (!sameDay(startDate, currentDate)) didDrag = true;
    paintPreview(startDate, currentDate);
  });

  const finishDrag = () => {
    if (!isDragging || !startDate) return;
    isDragging = false;
    const d1 = startDate;
    const d2 = currentDate || startDate;
    const ordered = d1.getTime() <= d2.getTime() ? [d1, d2] : [d2, d1];

    // Commit selection (works for both single-day click and multi-day/week drag)
    fp.setDate(ordered, true);
    formatAltDisplay(ordered);

    if (didDrag) {
      // Suppress Flatpickr's own click handler immediately following a drag
      const suppressClick = (ev) => {
        ev.stopImmediatePropagation();
        ev.preventDefault();
      };
      container.addEventListener('click', suppressClick, { capture: true, once: true });
      setTimeout(() => fp.close(), 30);
    } else {
      // Single click on an individual date: commit single day and close cleanly
      const suppressClick = (ev) => {
        ev.stopImmediatePropagation();
        ev.preventDefault();
      };
      container.addEventListener('click', suppressClick, { capture: true, once: true });
      setTimeout(() => fp.close(), 30);
    }

    startDate = null;
    currentDate = null;
    didDrag = false;
  };

  window.addEventListener('mouseup', finishDrag);
}
