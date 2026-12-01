import { Suspense } from "react";
import PostsClient from "@/app/posts-client";
import AppNavigation from "@/components/app-navigation";
import type { PlatformName } from "@/lib/platforms/types";

const platforms: PlatformName[] = ["youtube", "facebook", "instagram"];

function isPlatform(value: unknown): value is PlatformName {
  return typeof value === "string" && platforms.some((platform) => platform === value);
}

async function PostsContent({
  searchParams,
}: Pick<PageProps<"/">, "searchParams">) {
  const query = await searchParams;
  const id = typeof query.post === "string" ? query.post : null;
  const platform = isPlatform(query.platform) ? query.platform : null;

  return <PostsClient initialPost={id && platform ? { id, platform } : null} />;
}

export default function PostsPage({ searchParams }: PageProps<"/">) {
  return (
    <Suspense
      fallback={
        <main className="min-h-screen bg-slate-50 pb-16 sm:pb-0 overflow-x-hidden">
          <AppNavigation />
          <div className="mx-auto max-w-6xl animate-pulse space-y-3 px-4 py-6" aria-label="Loading posts">
            <div className="h-7 w-40 rounded bg-slate-200" />
            <div className="h-48 rounded-xl bg-white" />
          </div>
        </main>
      }
    >
      <PostsContent searchParams={searchParams} />
    </Suspense>
  );
}
