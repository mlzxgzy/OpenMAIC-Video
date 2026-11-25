import { CourseWorkspace } from '@/components/course-desk/course-workspace';

export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ id: string }> };

export default async function CourseDetailPage({ params }: Params) {
  const { id } = await params;
  return <CourseWorkspace courseId={id} />;
}
