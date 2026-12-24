import { clampView, cropToView, fitZoom, frameFor, isWholePhoto, viewToCrop, zoomAround } from '../../lib/crop';

const photo = { width: 4000, height: 3000 };
const poster = { width: 600, height: 900 };

describe('photo framing', () => {
  it('starts centred and covering the frame', () => {
    const c = viewToCrop(photo, { width: 300, height: 300 }, { zoom: 1, x: 0, y: 0 });
    expect(c.width).toBeCloseTo(0.75);
    expect(c.height).toBeCloseTo(1);
    expect(c.x).toBeCloseTo(0.125);
    expect(c.y).toBeCloseTo(0);
  });

  it('dragging the photo right shows more of its left side, and never leaves a gap', () => {
    const frame = { width: 300, height: 300 };
    const v = clampView(photo, frame, { zoom: 1, x: 999, y: 999 });
    const c = viewToCrop(photo, frame, v);
    expect(c.x).toBeCloseTo(0);
    expect(c.y).toBeCloseTo(0);
  });

  it('fitting a tall poster in a wide frame keeps all of it, with room at the sides', () => {
    const frame = frameFor(16 / 9, { width: 360, height: 500 });
    const c = viewToCrop(poster, frame, { zoom: fitZoom(poster, frame), x: 0, y: 0 });
    expect(c.y).toBeCloseTo(0);
    expect(c.height).toBeCloseTo(1);
    expect(c.x).toBeLessThan(0);
    expect(c.x + c.width).toBeGreaterThan(1);
  });

  it('the crop has the shape of the frame, and reopening restores the same framing', () => {
    const frame = frameFor(16 / 9, { width: 360, height: 500 });
    const v = clampView(photo, frame, { zoom: 2.2, x: 60, y: -40 });
    const c = viewToCrop(photo, frame, v);
    expect((c.width * photo.width) / (c.height * photo.height)).toBeCloseTo(16 / 9);
    const back = cropToView(photo, frame, c);
    expect(back.zoom).toBeCloseTo(v.zoom);
    expect(back.x).toBeCloseTo(v.x);
    expect(back.y).toBeCloseTo(v.y);
  });

  it('pinching keeps the spot under the fingers in place', () => {
    const at = { x: 50, y: 20 };
    const v = zoomAround({ zoom: 1, x: 0, y: 0 }, 2, at);
    // 50 from the centre at zoom 1 is 100 at zoom 2: the photo shifts by -50 to hold it still
    expect(v).toEqual({ zoom: 2, x: -50, y: -20 });
  });

  it('an untouched photo in its own shape needs no cutting', () => {
    const frame = frameFor(photo.width / photo.height, { width: 360, height: 500 });
    expect(isWholePhoto(viewToCrop(photo, frame, { zoom: 1, x: 0, y: 0 }))).toBe(true);
  });
});
