/** Keep focus on the trigger. The list is rendered in the page, even inside the gallery dialog. */
export class Dropdown {
  readonly button = document.createElement('button');
  private readonly value = document.createElement('span');
  private readonly list = document.createElement('div');
  private selected = -1;
  private active = -1;
  private prefix = '';
  private typed = 0;

  constructor(host: HTMLElement, name: string, choose: (index: number) => void) {
    const { button, list } = this;
    host.classList.add('dropdown');
    button.type = 'button';
    button.setAttribute('role', 'combobox');
    button.setAttribute('aria-label', name);
    button.setAttribute('aria-expanded', 'false');
    button.setAttribute('aria-haspopup', 'listbox');
    list.id = host.id + '-options';
    button.setAttribute('aria-controls', list.id);
    button.append(this.value);
    list.hidden = true;
    list.setAttribute('role', 'listbox');
    list.setAttribute('aria-label', name);
    host.append(button, list);

    const commit = (index: number) => {
      this.close();
      if (index >= 0 && index !== this.selected) choose(index);
    };
    button.addEventListener('click', () => list.hidden ? this.open() : this.close());
    list.addEventListener('mousedown', (e) => e.preventDefault());
    list.addEventListener('click', (e) => {
      const option = (e.target as Element).closest<HTMLElement>('[role=option]');
      if (!option) return;
      commit(Number(option.dataset.index));
      button.blur(); // give shortcuts back to the player after a pointer selection
    });
    button.addEventListener('blur', () => this.close());
    document.addEventListener('pointerdown', (e) => {
      if (!list.hidden && !host.contains(e.target as Node)) this.close();
    });
    button.addEventListener('keydown', (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.key === 'Tab') return;
      if (e.key === 'Escape' && list.hidden) return;
      const last = list.childElementCount - 1;
      switch (e.key) {
        case 'Escape': this.close(); break;
        case 'Enter': case ' ':
          if (!e.repeat) {
            if (list.hidden) this.open();
            else commit(this.active);
          }
          break;
        case 'ArrowDown': case 'ArrowUp':
          if (list.hidden) this.open();
          else this.highlight(Math.max(0, Math.min(last, this.active + (e.key === 'ArrowDown' ? 1 : -1))));
          break;
        case 'Home': case 'End':
          if (list.hidden) this.open();
          this.highlight(e.key === 'Home' ? 0 : last);
          break;
        default: {
          if (e.key.length !== 1) return;
          if (list.hidden) this.open();
          this.prefix = (e.timeStamp - this.typed < 700 ? this.prefix : '') + e.key.toLowerCase();
          this.typed = e.timeStamp;
          const index = [...list.children].findIndex((row) => row.textContent?.toLowerCase().startsWith(this.prefix));
          if (index !== -1) this.highlight(index);
        }
      }
      e.preventDefault();
      e.stopPropagation();
    });
    const resize = () => {
      if (!list.hidden) {
        this.place();
        this.highlight(this.active);
      }
    };
    window.addEventListener('resize', resize);
    window.visualViewport?.addEventListener('resize', resize);
    new ResizeObserver(resize).observe(button);
  }

  get index(): number { return this.selected; }

  setOptions(names: string[], index: number): void {
    this.close();
    this.list.replaceChildren(...names.map((name, i) => {
      const row = document.createElement('div');
      row.id = this.list.id + '-' + i;
      row.dataset.index = String(i);
      row.setAttribute('role', 'option');
      row.setAttribute('aria-selected', 'false');
      row.textContent = name;
      return row;
    }));
    this.select(index);
  }

  /** An audio input only becomes selected after the player confirms the switch. */
  select(index: number): void {
    this.list.children[this.selected]?.setAttribute('aria-selected', 'false');
    this.selected = index;
    const row = this.list.children[index];
    row?.setAttribute('aria-selected', 'true');
    this.value.textContent = row?.textContent ?? '';
  }

  private open(): void {
    if (!this.list.childElementCount) return;
    this.button.focus({ preventScroll: true });
    this.list.hidden = false;
    this.button.setAttribute('aria-expanded', 'true');
    this.place();
    this.highlight(Math.max(0, this.selected));
  }

  close(): void {
    if (this.list.hidden) return;
    this.list.hidden = true;
    this.prefix = '';
    this.button.setAttribute('aria-expanded', 'false');
    this.button.removeAttribute('aria-activedescendant');
  }

  private highlight(index: number): void {
    const { list } = this;
    list.children[this.active]?.removeAttribute('data-active');
    this.active = index;
    const row = list.children[index] as HTMLElement;
    this.button.setAttribute('aria-activedescendant', row.id);
    row.dataset.active = '';
    const top = row.offsetTop - 5, bottom = row.offsetTop + row.offsetHeight + 5;
    if (top < list.scrollTop) list.scrollTop = top;
    else if (bottom > list.scrollTop + list.clientHeight) list.scrollTop = bottom - list.clientHeight;
  }

  /** Open above a low trigger and constrain the popup to the visible screen. */
  private place(): void {
    const rect = this.button.getBoundingClientRect();
    const viewport = window.visualViewport;
    const width = viewport?.width ?? innerWidth, height = viewport?.height ?? innerHeight;
    const left = viewport?.offsetLeft ?? 0, top = viewport?.offsetTop ?? 0;
    const below = top + height - rect.bottom - 18, above = rect.top - top - 18;
    const { list } = this;
    list.style.maxWidth = Math.min(380, width - 24) + 'px';
    list.style.minWidth = Math.min(width - 24, Math.max(rect.width, 216)) + 'px';
    const up = below < list.scrollHeight + 2 && above > below;
    list.style.maxHeight = Math.max(0, up ? above : below) + 'px';
    const x = rect.left + rect.width / 2 > left + width / 2 ? rect.right - list.offsetWidth : rect.left;
    list.style.left = Math.max(left + 12, Math.min(x, left + width - list.offsetWidth - 12)) + 'px';
    list.style.top = (up ? rect.top - list.offsetHeight - 6 : rect.bottom + 6) + 'px';
  }
}
