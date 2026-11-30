import { setDisplayMode } from './displayMode';

describe('setDisplayMode', () => {
  beforeEach(() => {
    process.env.REACT_APP_BACKEND_URL = 'http://test-backend';
  });

  it('POSTs the mode to the display-mode endpoint', async () => {
    const post = jest.fn().mockResolvedValue({ data: { display_mode: 'teams' } });
    const authHeaders = () => ({ Authorization: 'Bearer token' });
    const result = await setDisplayMode('evt1', 'teams', authHeaders, post);
    expect(post).toHaveBeenCalledWith(
      'http://test-backend/api/events/evt1/display-mode',
      { mode: 'teams' },
      { headers: { Authorization: 'Bearer token' } }
    );
    expect(result).toEqual({ display_mode: 'teams' });
  });

  it('rejects an unknown mode without calling the API', async () => {
    const post = jest.fn();
    await expect(
      setDisplayMode('evt1', 'bogus', () => ({}), post)
    ).rejects.toThrow('Unknown display mode');
    expect(post).not.toHaveBeenCalled();
  });
});
