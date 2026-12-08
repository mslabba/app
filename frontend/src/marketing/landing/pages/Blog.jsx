import { Fragment } from 'react';
import { PageHero } from '../components/site/PageHero';
import { Reveal } from '../components/site/Reveal';
import { Link } from 'react-router-dom';
import { SignupBand } from '../components/site/SignupBand';
import useSeo from '../hooks/useSeo';
import { POSTS } from '../lib/blog';

// The design snapshot fetched posts from /api/posts (its offline server).
// There is no such endpoint on the real backend, so the three articles
// from the snapshot are bundled with the site in lib/blog.js instead.
function Blog() {
  useSeo(
    'Blog | Player Auction Guides for League Organisers | PowerAuction',
    'Guides on running cricket and football player auctions, LED wall setups and squad rules.'
  );
  return (
    <Fragment>
      <PageHero
        testId="blog-hero"
        eyebrow="Blog"
        lines={[
          {
            text: 'The auction',
          },
          {
            text: 'playbook.',
            className: 'text-[var(--gold)]',
          },
        ]}
        intro="Practical guides for organisers running player auctions."
      />
      <section className="mx-auto max-w-7xl px-5 py-20 lg:px-8">
        <div className="grid gap-8 md:grid-cols-3">
          {POSTS.map((p, i) => (
            <Reveal delay={i * 0.08}>
              <Link
                to={`/blog/${p.slug}`}
                data-testid={`blog-card-${p.slug}`}
                className="group block h-full border border-white/10 bg-[#0D111A] transition-[border-color,transform] duration-500 hover:-translate-y-1 hover:border-[var(--volt)]"
              >
                <div className="aspect-[16/10] overflow-hidden">
                  <img
                    src={p.cover}
                    alt=""
                    className="h-full w-full object-cover transition-transform duration-700 group-hover:scale-105"
                  />
                </div>
                <div className="p-6">
                  <p className="font-mono-data text-xs uppercase tracking-widest text-[var(--volt)]">
                    {p.category} · {p.read_minutes} min read
                  </p>
                  <h2 className="mt-3 font-display text-3xl font-extrabold uppercase leading-[0.95]">
                    {p.title}
                  </h2>
                  <p className="mt-3 text-sm leading-relaxed text-slate-300">{p.excerpt}</p>
                </div>
              </Link>
            </Reveal>
          ))}
        </div>
      </section>
      <SignupBand />
    </Fragment>
  );
}
export default Blog;
