import { Fragment } from 'react';
import { Link, useParams } from 'react-router-dom';
import { motion } from 'framer-motion';
import { SignupBand } from '../components/site/SignupBand';
import useSeo from '../hooks/useSeo';
import { getPost } from '../lib/blog';

// The design snapshot fetched the article from /api/posts/:slug (its
// offline server). There is no such endpoint on the real backend, so the
// article comes from the bundled data in lib/blog.js instead.
function BlogPost() {
  const { slug } = useParams();
  const p = getPost(slug);
  useSeo(
    p && p.title ? `${p.title} | PowerAuction Blog` : 'PowerAuction Blog',
    p ? p.excerpt : undefined
  );
  const body = Array.isArray(p && p.body) ? p.body : [];
  return (
    <Fragment>
      <article data-testid="blog-post" className="mx-auto max-w-3xl px-5 pb-20 pt-32 lg:pt-40">
        <Link
          to="/blog"
          data-testid="blog-back-link"
          className="font-mono-data text-xs uppercase tracking-widest text-[var(--volt)]"
        >
          ← All articles
        </Link>
        {!p && (
          <p data-testid="blog-post-error" className="mt-10 text-slate-300">
            This article could not be found.
          </p>
        )}
        {p && (
          <Fragment>
            <p className="mt-8 font-mono-data text-xs uppercase tracking-widest text-slate-400">
              {p.category} · {p.published_at} · {p.read_minutes} min read
            </p>
            <h1
              data-testid="blog-post-title"
              className="mt-4 font-display text-5xl font-black uppercase italic leading-[0.9] sm:text-6xl"
            >
              {p.title}
            </h1>
            <motion.img
              initial={{
                clipPath: 'inset(0 100% 0 0)',
              }}
              animate={{
                clipPath: 'inset(0 0% 0 0)',
              }}
              transition={{
                duration: 1.1,
                ease: [0.16, 1, 0.3, 1],
              }}
              src={p.cover}
              alt=""
              className="mt-10 aspect-[16/9] w-full object-cover"
            />
            <div className="mt-10 space-y-5">
              {body.map((b, i) =>
                b.type === 'h2' ? (
                  <h2
                    key={i}
                    className="pt-4 font-display text-3xl font-extrabold uppercase text-[var(--gold)]"
                  >
                    {b.text}
                  </h2>
                ) : (
                  <p key={i} className="text-base leading-relaxed text-slate-200 md:text-lg">
                    {b.text}
                  </p>
                )
              )}
            </div>
          </Fragment>
        )}
      </article>
      <SignupBand />
    </Fragment>
  );
}
export default BlogPost;
