export default function Loading() {
  return (
    <div role="status" aria-label="Opening page" className="tool-page">
      <div className="shimmer h-10 w-44 rounded-lg" />
      <div className="shimmer h-12 rounded-xl" />
      <div className="shimmer h-24 rounded-xl" />
    </div>
  );
}
