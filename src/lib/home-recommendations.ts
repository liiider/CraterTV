export type HomeRecommendationSection =
  | 'movies'
  | 'tvShows'
  | 'varietyShows'
  | 'animes';

type RecommendationRequests<T> = Record<HomeRecommendationSection, Promise<T>>;
type RecommendationResults<T> = Record<
  HomeRecommendationSection,
  T | undefined
>;

export async function settleRecommendations<T>(
  requests: RecommendationRequests<T>,
  onRejected?: (section: HomeRecommendationSection, reason: unknown) => void,
  onRow?: (section: HomeRecommendationSection, result: T | undefined) => void
): Promise<RecommendationResults<T>> {
  const sections: HomeRecommendationSection[] = [
    'movies',
    'tvShows',
    'varietyShows',
    'animes',
  ];
  const [movies, tvShows, varietyShows, animes] = await Promise.all(
    sections.map(async (section) => {
      let value: T | undefined;
      try {
        value = await requests[section];
      } catch (reason) {
        onRejected?.(section, reason);
      }
      onRow?.(section, value);
      return value;
    })
  );
  return { movies, tvShows, varietyShows, animes };
}
