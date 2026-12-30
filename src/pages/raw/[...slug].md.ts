import type { APIRoute, GetStaticPaths } from 'astro';
import { getCollection } from 'astro:content';

interface Props {
	markdown: string;
}

export const getStaticPaths = (async () => {
	const docs = await getCollection('docs', ({ data }) => !data.draft);

	return docs
		.filter((entry) => Boolean(entry.body?.trim()))
		.map((entry) => ({
			params: { slug: entry.id },
			props: { markdown: entry.body ?? '' },
		}));
}) satisfies GetStaticPaths;

export const GET: APIRoute<Props> = ({ props }) =>
	new Response(props.markdown, {
		headers: { 'Content-Type': 'text/markdown; charset=utf-8' },
	});
