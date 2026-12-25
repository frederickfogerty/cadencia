import { useParams } from "wouter";

import { BackButton } from "@/components/back-button";
import { LessonLoop } from "@/components/lesson/lesson-loop";
import { LessonSkeleton } from "@/components/lesson/lesson-skeleton";
import { LoadError } from "@/components/load-error";
import { useCourseManifest } from "@/lib/course";

/** /lesson/:id - one lesson of the fixed course. */
export default function LessonPlayerPage() {
  const params = useParams<{ id: string }>();
  const manifestState = useCourseManifest();

  let content: React.ReactNode;
  if (manifestState.status === "loading") {
    content = <LessonSkeleton />;
  } else if (manifestState.status === "error") {
    content = (
      <>
        <header>
          <BackButton />
        </header>
        <LoadError headingLevel="h1" onRetry={manifestState.retry} />
      </>
    );
  } else {
    const { lessons } = manifestState.manifest;
    const lesson = lessons.find((l) => l.id === params.id);
    content = lesson ? (
      <LessonLoop
        key={lesson.id}
        lesson={lesson}
        position={`Lesson ${lesson.index} of ${lessons.length}`}
      />
    ) : (
      <>
        <header>
          <BackButton />
        </header>
        <div className="flex flex-1 flex-col items-center justify-center gap-base pb-gutter text-center">
          <h1 className="font-display text-display">Lesson not found</h1>
          <p>This lesson does not exist in your course.</p>
        </div>
      </>
    );
  }

  return <main className="flex flex-1 flex-col pt-3">{content}</main>;
}
