const icon = (body: string) => `<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" focusable="false">${body}</svg>`;
const line = 'fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"';

export const icons = {
  play: icon('<path fill="currentColor" d="M7 4.6v14.8a.8.8 0 0 0 1.2.7l12-7.4a.8.8 0 0 0 0-1.4l-12-7.4A.8.8 0 0 0 7 4.6z"/>'),
  pause: icon('<path fill="currentColor" d="M6.5 4h3.6v16H6.5zM13.9 4h3.6v16h-3.6z"/>'),
  stop: icon('<path fill="currentColor" d="M6.5 6.5h11v11h-11z"/>'),
  previous: icon('<path fill="currentColor" d="M19 5.4v13.2a.6.6 0 0 1-.95.5L8.6 12.5a.6.6 0 0 1 0-1l9.45-6.6a.6.6 0 0 1 .95.5zM5 5h2v14H5z"/>'),
  next: icon('<path fill="currentColor" d="M5 5.4v13.2a.6.6 0 0 0 .95.5l9.45-6.6a.6.6 0 0 0 0-1L5.95 4.9a.6.6 0 0 0-.95.5zM17 5h2v14h-2z"/>'),
  volume: icon(`<path fill="currentColor" d="M4 9.5v5h3.2L12 18.6V5.4L7.2 9.5z"/><path ${line} d="M15.2 9.2a4 4 0 0 1 0 5.6M17.8 6.8a7.4 7.4 0 0 1 0 10.4"/>`),
  scenes: icon(`<path ${line} d="M4 5h6v6H4zM14 5h6v6h-6zM4 15h6v5H4zM14 15h6v5h-6z"/>`),
  fullscreen: icon(`<path ${line} d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>`),
};
