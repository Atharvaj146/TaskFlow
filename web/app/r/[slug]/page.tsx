import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import type { Roadmap } from '@/lib/types';
import { RoadmapView } from './roadmap-view';

const API = process.env.API_URL || process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000';

async function load(slug: string): Promise<Roadmap | null> {
  const res = await fetch(`${API}/public/roadmaps/${encodeURIComponent(slug)}`, { next: { revalidate: 30 } });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Roadmap request failed (${res.status})`);
  return res.json();
}

export async function generateMetadata({ params }: { params: { slug: string } }): Promise<Metadata> {
  const data = await load(params.slug).catch(() => null);
  if (!data) return { title: 'Roadmap not found' };
  return {
    title: `${data.roadmap.name} roadmap`,
    description: data.roadmap.description ?? `What ${data.roadmap.workspaceName} is planning, building and has shipped.`,
  };
}

/** Server-rendered so the roadmap is fast and indexable; votes and feedback hydrate on the client. */
export default async function PublicRoadmapPage({ params }: { params: { slug: string } }) {
  const data = await load(params.slug);
  if (!data) notFound();
  return <RoadmapView slug={params.slug} initial={data} />;
}
