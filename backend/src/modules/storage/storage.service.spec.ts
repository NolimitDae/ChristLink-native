import { isOwnUpload, StorageService } from './storage.service';

describe('StorageService public uploads', () => {
  const saved = { ...process.env };
  afterEach(() => {
    process.env = { ...saved };
  });

  it('refuses a public upload when R2_PUBLIC_URL is missing, before storing anything', async () => {
    process.env.R2_ACCOUNT_ID = 'acct';
    process.env.R2_ACCESS_KEY_ID = 'id';
    process.env.R2_SECRET_ACCESS_KEY = 'secret';
    process.env.R2_BUCKET = 'christlink-media';
    delete process.env.R2_PUBLIC_URL;
    const storage = new StorageService();
    const put = jest.spyOn(storage as unknown as { put: () => Promise<void> }, 'put');
    await expect(storage.putDataUrl('avatars', 'u1', 'data:image/png;base64,AAAA')).rejects.toMatchObject({ status: 503 });
    expect(put).not.toHaveBeenCalled();
  });
});

describe('isOwnUpload', () => {
  const saved = { ...process.env };
  afterEach(() => {
    process.env = { ...saved };
  });

  it('accepts only files this API stored for the owner under the prefix', () => {
    process.env.R2_PUBLIC_URL = 'https://files.example.com/';
    const ok = 'https://files.example.com/posts/u1/0b7c1f9e-1c1a-4d2e-9a43-0f6a6b1c2d3e.webp';
    expect(isOwnUpload(ok, 'posts', 'u1')).toBe(true);
    expect(isOwnUpload(ok, 'posts', 'u2')).toBe(false);
    expect(isOwnUpload(ok, 'avatars', 'u1')).toBe(false);
    expect(isOwnUpload('https://evil.example/posts/u1/a.webp', 'posts', 'u1')).toBe(false);
    expect(isOwnUpload('https://files.example.com/posts/u1/../u2/a.webp', 'posts', 'u1')).toBe(false);
    expect(isOwnUpload('https://files.example.com/posts/u1/a.webp?x=1', 'posts', 'u1')).toBe(false);
    expect(isOwnUpload(42, 'posts', 'u1')).toBe(false);
  });

  it('accepts nothing when R2_PUBLIC_URL is missing', () => {
    delete process.env.R2_PUBLIC_URL;
    expect(isOwnUpload('undefined/posts/u1/a.webp', 'posts', 'u1')).toBe(false);
  });
});
