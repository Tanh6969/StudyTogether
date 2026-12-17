import { useEffect, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { PageLoadingSkeleton } from '../../components/ui/Skeleton';
import { resolveWorkspace } from '../../lib/workspaceNavigation';

export function WorkspaceStart({ userId }: { userId: string }) {
  const [result, setResult] = useState<string | null>(null);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let current = true;
    void resolveWorkspace(userId).then(
      (destination) => { if (current) setResult(destination); },
      () => { if (current) setError(true); },
    );
    return () => { current = false; };
  }, [userId, attempt]);

  if (result) return <Navigate to={result} replace />;
  if (!error) return <PageLoadingSkeleton />;
  return (
    <main className="mx-auto max-w-screen-sm p-8 text-center">
      <h1 className="text-xl font-bold text-slate-900">Không mở được không gian học</h1>
      <p role="alert" className="mt-2 text-slate-600">Không tải được danh sách nhóm đã tham gia.</p>
      <div className="mt-5 flex flex-wrap items-center justify-center gap-4">
        <button type="button" className="rounded-lg bg-blue-700 px-4 py-2 text-white"
          onClick={() => { setError(false); setAttempt((value) => value + 1); }}>Thử lại</button>
        <Link className="text-blue-700 underline" to="/groups">Khám phá nhóm</Link>
      </div>
    </main>
  );
}
