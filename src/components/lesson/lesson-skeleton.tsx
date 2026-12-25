/** Stands in for the player while a lesson is on its way. */
export function LessonSkeleton() {
  return (
    <>
      <p role="status" className="sr-only">
        Loading lesson
      </p>
      <div
        aria-hidden
        className="flex flex-1 animate-pulse flex-col items-center justify-center"
      >
        <div className="size-ring rounded-full bg-foreground/10" />
      </div>
    </>
  );
}
