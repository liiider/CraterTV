import { settleRecommendations } from '../home-recommendations';

describe('settleRecommendations', () => {
  it('reports each finished row while another row is still pending', async () => {
    let release!: (titles: string[]) => void;
    const onRow = jest.fn();
    const pending = settleRecommendations(
      {
        movies: Promise.resolve(['movie']),
        tvShows: new Promise<string[]>((resolve) => {
          release = resolve;
        }),
        varietyShows: Promise.resolve([]),
        animes: Promise.reject(new Error('unavailable')),
      },
      undefined,
      onRow
    );
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(onRow).toHaveBeenCalledWith('movies', ['movie']);
    expect(onRow).toHaveBeenCalledWith('animes', undefined);
    expect(onRow).toHaveBeenCalledTimes(3);
    release(['tv']);
    await pending;
    expect(onRow).toHaveBeenCalledWith('tvShows', ['tv']);
  });

  it('keeps successful recommendation sections when one request fails', async () => {
    const results = await settleRecommendations({
      movies: Promise.resolve(['movie']),
      tvShows: Promise.reject(new Error('tv request failed')),
      varietyShows: Promise.resolve(['variety']),
      animes: Promise.resolve(['anime']),
    });

    expect(results.movies).toEqual(['movie']);
    expect(results.tvShows).toBeUndefined();
    expect(results.varietyShows).toEqual(['variety']);
    expect(results.animes).toEqual(['anime']);
  });
});
