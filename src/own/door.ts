import { ENDINGS, fromDrop, fromList, type Found } from './collect';

/** Where files come in: the browser's own file picker, or anything dropped on the page at any moment. */
export class Door {
  private readonly picker = document.createElement('input');
  private readonly invitation = document.createElement('div');
  private drops = 0;

  constructor(private readonly found: (found: Found) => void) {
    this.picker.type = 'file';
    this.picker.multiple = true;
    this.picker.accept = ['audio/*', ...ENDINGS.map((ending) => `.${ending}`)].join();
    this.picker.addEventListener('change', () => {
      this.drops++; // a drop that is still being searched has been overtaken
      found(fromList(this.picker.files!));
      this.picker.value = ''; // or choosing the same files again would do nothing
    });

    this.invitation.className = 'invitation';
    this.invitation.innerHTML = '<p>Drop your music to play it</p>';
    this.invitation.hidden = true;
    document.body.append(this.invitation);
    window.addEventListener('dragenter', (e) => this.welcome(e));
    window.addEventListener('dragover', (e) => this.welcome(e));
    // The invitation covers the page, so what leaves it leaves the page. And pointers do not move while something is
    // dragged, so if one does and no browser said that the drag was over, it is.
    for (const over of ['dragleave', 'pointermove']) {
      this.invitation.addEventListener(over, () => { this.invitation.hidden = true; });
    }
    window.addEventListener('drop', (e) => void this.take(e));
  }

  choose(): void {
    this.picker.click();
  }

  /** Without this, the browser would leave the page and open the file instead. */
  private welcome(e: DragEvent): void {
    if (!e.dataTransfer?.types.includes('Files')) return; // text or a link, which is none of our business
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    if (!this.invitation.hidden) return;
    this.invitation.hidden = false;
    document.querySelector<HTMLDialogElement>('dialog[open]')?.close(); // it would lie on top
  }

  private async take(e: DragEvent): Promise<void> {
    if (!e.dataTransfer?.types.includes('Files')) return;
    e.preventDefault();
    this.invitation.hidden = true;
    const drop = ++this.drops;
    const found = await fromDrop(e.dataTransfer);
    if (drop === this.drops) this.found(found);
  }
}
