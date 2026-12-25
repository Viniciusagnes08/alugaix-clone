import React, { useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, GripVertical, ImagePlus, Star, Trash2, TriangleAlert } from 'lucide-react';

export const photoMax = 20;
export const photoMin = 5;
const side = 1600;

// Phone photos have 5 to 10 MB. Shrinking them here makes the upload quick.
export async function shrink(file) {
  let picture;
  try {
    picture = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    throw new Error(`Não foi possível abrir ${file.name}. Use uma foto JPG, PNG ou WebP.`);
  }
  const { width, height } = picture;
  const scale = Math.min(1, side / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const paint = canvas.getContext('2d');
  paint.fillStyle = '#fff';
  paint.fillRect(0, 0, canvas.width, canvas.height);
  paint.drawImage(picture, 0, 0, canvas.width, canvas.height);
  picture.close();
  return { url: canvas.toDataURL('image/jpeg', 0.84), width, height };
}
const problem = (p) =>
  !p.width
    ? ''
    : Math.max(p.width, p.height) < 1000
      ? 'Foto pequena: pode ficar borrada'
      : p.height > p.width
        ? 'Foto em pé: prefira deitada'
        : '';

export default function PhotoPicker({ photos, setPhotos }) {
  const input = useRef(),
    grid = useRef(),
    dragged = useRef(null);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [over, setOver] = useState(false),
    [held, setHeld] = useState(null);
  async function add(files) {
    files = [...files].filter((f) => f.type.startsWith('image/') || /\.(jpe?g|png|webp|heic)$/i.test(f.name));
    if (!files.length || busy) return;
    const room = photoMax - photos.length;
    setError(files.length > room ? `O limite é de ${photoMax} fotos. As demais ficaram de fora.` : '');
    setBusy(true);
    // One at a time keeps memory low on phones.
    for (const file of files.slice(0, room))
      try {
        const next = await shrink(file);
        setPhotos((list) => (list.some((p) => p.url === next.url) ? list : [...list, next]));
      } catch (e) {
        setError(e.message);
      }
    setBusy(false);
  }
  const move = (from, to) =>
    setPhotos((list) => {
      const next = [...list];
      next.splice(to, 0, next.splice(from, 1)[0]);
      return next;
    });
  // Pointer events cover mouse and touch with the same code.
  function grab(e, i) {
    if (e.button || (e.pointerType !== 'mouse' && !e.target.closest('.shot-grip')) || e.target.closest('.shot-tools'))
      return;
    e.preventDefault();
    dragged.current = i;
    setHeld(i);
    grid.current.setPointerCapture(e.pointerId);
  }
  function drag(e) {
    if (dragged.current === null) return;
    const items = [...grid.current.querySelectorAll('[data-shot]')];
    const to = items.findIndex((el) => {
      const r = el.getBoundingClientRect();
      return e.clientX > r.left && e.clientX < r.right && e.clientY > r.top && e.clientY < r.bottom;
    });
    if (to < 0 || to === dragged.current) return;
    move(dragged.current, to);
    dragged.current = to;
    setHeld(to);
  }
  function drop() {
    dragged.current = null;
    setHeld(null);
  }
  const missing = photoMin - photos.length;
  return (
    <div className="photo-picker">
      <button
        type="button"
        className={'photo-drop ' + (over ? 'over ' : '') + (photos.length ? 'small' : '')}
        disabled={busy || photos.length >= photoMax}
        onClick={() => input.current.click()}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          add(e.dataTransfer.files);
        }}
      >
        <ImagePlus size={photos.length ? 22 : 34} strokeWidth={1.6} aria-hidden="true" />
        <b>{busy ? 'Preparando fotos…' : photos.length ? 'Adicionar mais fotos' : 'Escolha as fotos ou arraste para cá'}</b>
        <span>JPG, PNG ou WebP. Reduzimos o tamanho automaticamente.</span>
      </button>
      <input
        ref={input}
        type="file"
        multiple
        hidden
        accept="image/jpeg,image/png,image/webp"
        onChange={(e) => {
          add(e.target.files);
          e.target.value = '';
        }}
      />
      {error && <p role="alert">{error}</p>}
      <p className="photo-status" role="status">
        <b>
          {photos.length} de {photoMax} fotos
        </b>
        {missing > 0
          ? missing === 1
            ? 'Falta 1 para o mínimo'
            : `Faltam ${missing} para o mínimo`
          : 'A primeira é a capa. Arraste para mudar a ordem.'}
      </p>
      <div className="photo-grid" ref={grid} onPointerMove={drag} onPointerUp={drop} onPointerCancel={drop}>
        {photos.map((p, i) => (
          <figure key={p.url} data-shot className={held === i ? 'held' : ''} onPointerDown={(e) => grab(e, i)}>
            <img
              src={p.url}
              alt={'Foto ' + (i + 1)}
              draggable={false}
              onLoad={(e) => {
                const { naturalWidth: width, naturalHeight: height } = e.currentTarget;
                if (!p.width) setPhotos((list) => list.map((x) => (x.url === p.url ? { ...x, width, height } : x)));
              }}
            />
            {!i && <span className="cover-tag">Capa</span>}
            <span className="shot-grip" aria-hidden="true">
              <GripVertical size={18} />
            </span>
            <div className="shot-tools">
              {i > 0 && (
                <button type="button" aria-label={`Usar foto ${i + 1} como capa`} title="Usar como capa" onClick={() => move(i, 0)}>
                  <Star size={16} />
                </button>
              )}
              <button type="button" aria-label={`Mover foto ${i + 1} para trás`} disabled={!i} onClick={() => move(i, i - 1)}>
                <ArrowLeft size={16} />
              </button>
              <button
                type="button"
                aria-label={`Mover foto ${i + 1} para a frente`}
                disabled={i === photos.length - 1}
                onClick={() => move(i, i + 1)}
              >
                <ArrowRight size={16} />
              </button>
              <button
                type="button"
                aria-label={`Excluir foto ${i + 1}`}
                onClick={() => setPhotos((list) => list.filter((x) => x.url !== p.url))}
              >
                <Trash2 size={16} />
              </button>
            </div>
            {problem(p) && (
              <figcaption>
                <TriangleAlert size={14} aria-hidden="true" /> {problem(p)}
              </figcaption>
            )}
          </figure>
        ))}
      </div>
    </div>
  );
}
