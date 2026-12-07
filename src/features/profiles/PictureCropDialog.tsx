// SPDX-License-Identifier: GPL-3.0-or-later
import { useImperativeHandle, useLayoutEffect, useRef, type Ref } from 'react';

export interface PictureCropHandle {
  crop(picture: string): Promise<string | null>;
}

export function PictureCropDialog({ ref }: { ref: Ref<PictureCropHandle> }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const previewRef = useRef<HTMLCanvasElement>(null);
  const zoomRef = useRef<HTMLInputElement>(null);
  const horizontalRef = useRef<HTMLInputElement>(null);
  const verticalRef = useRef<HTMLInputElement>(null);
  const session = useRef<{
    draw: () => void;
    resolve: (confirmed: boolean) => void;
    reject: (error: unknown) => void;
  } | null>(null);

  useImperativeHandle(
    ref,
    () => ({
      async crop(picture) {
        const image = new Image();
        image.src = picture;
        await image.decode();
        const dialog = dialogRef.current;
        const context = previewRef.current?.getContext('2d');
        const zoom = zoomRef.current;
        const horizontal = horizontalRef.current;
        const vertical = verticalRef.current;
        if (!dialog || !context || !zoom || !horizontal || !vertical) {
          throw new Error('Cannot crop this picture.');
        }

        const draw = () => {
          const { width, height } = context.canvas;
          const side = Math.min(image.naturalWidth, image.naturalHeight) / zoom.valueAsNumber;
          const x = ((image.naturalWidth - side) * horizontal.valueAsNumber) / 100;
          const y = ((image.naturalHeight - side) * vertical.valueAsNumber) / 100;
          context.clearRect(0, 0, width, height);
          context.drawImage(image, x, y, side, side, 0, 0, width, height);
        };

        zoom.form?.reset();
        draw();
        dialog.returnValue = '';
        dialog.showModal();
        try {
          dialog.querySelector<HTMLButtonElement>('button[value="cancel"]')?.focus();
          const confirmed = await new Promise<boolean>((resolve, reject) => {
            session.current = { draw, resolve, reject };
          });
          return confirmed ? context.canvas.toDataURL('image/png') : null;
        } finally {
          session.current = null;
          dialog.close();
        }
      },
    }),
    [],
  );

  useLayoutEffect(() => () => session.current?.resolve(false), []);

  function redraw() {
    try {
      session.current?.draw();
    } catch (error) {
      session.current?.reject(error);
    }
  }

  return (
    <dialog
      id="picture-crop"
      className="launcher-dialog dialog-wide"
      ref={dialogRef}
      aria-labelledby="picture-crop-title"
      onClose={(event) => {
        if (!event.currentTarget.open) {
          session.current?.resolve(event.currentTarget.returnValue === 'confirm');
        }
      }}
    >
      <form
        method="dialog"
        onInput={redraw}
      >
        <h2 id="picture-crop-title">Crop profile picture</h2>
        <canvas
          id="crop-preview"
          ref={previewRef}
          width={256}
          height={256}
          aria-label="Cropped picture preview"
        />
        <label>
          Zoom
          <input
            id="crop-zoom"
            aria-label="Zoom"
            ref={zoomRef}
            type="range"
            min="1"
            max="4"
            step="0.05"
            defaultValue="1"
          />
        </label>
        <label>
          Horizontal position
          <input
            id="crop-x"
            aria-label="Horizontal position"
            ref={horizontalRef}
            type="range"
            min="0"
            max="100"
            defaultValue="50"
          />
        </label>
        <label>
          Vertical position
          <input
            id="crop-y"
            aria-label="Vertical position"
            ref={verticalRef}
            type="range"
            min="0"
            max="100"
            defaultValue="50"
          />
        </label>
        <div className="dialog-actions">
          <button
            className="btn"
            type="submit"
            value="cancel"
          >
            Cancel
          </button>
          <button
            className="btn sunset"
            type="submit"
            value="confirm"
          >
            Save picture
          </button>
        </div>
      </form>
    </dialog>
  );
}
