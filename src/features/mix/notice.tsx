// Why your answer wasn't saved, once the view has moved on from answering.
export function Notice({ text }: { text?: string }) {
  if (!text) return null;
  return (
    <p role="alert" className="mt-4 px-1 text-sm font-medium text-rose-tint-text">
      {text}
    </p>
  );
}
