"use client";

import { RouteError } from "@/components/route-error";

export default function AppealsError({
  error,
  retry,
}: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  return <RouteError error={error} reset={retry} />;
}
