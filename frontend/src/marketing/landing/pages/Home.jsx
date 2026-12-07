import { Fragment } from 'react';
import { Hero } from '../components/home/Hero';
import { Marquee } from '../components/site/Marquee';
import { Showcase } from '../components/home/Showcase';
import { Bento, Steps } from '../components/home/Features';
import { SignupBand } from '../components/site/SignupBand';
import useSeo from '../hooks/useSeo';

// NOTE: the design snapshot had a testimonials teaser here ("Heard in the
// room.") fed by /testimonials — every quote in that feed was a
// "[Placeholder testimonial]", so the section is omitted entirely rather
// than shipping made-up quotes. It can come back once real organiser
// quotes are approved.

function Home() {
  useSeo(
    'PowerAuction | Sports Player Auction Software for Cricket & Football Leagues',
    'Run cricket, football and league player auctions like a TV broadcast with live bidding, player cards and LED wall displays. Sign up free.'
  );
  return (
    <Fragment>
      <Hero />
      <Marquee />
      <Showcase />
      <Steps />
      <Bento />
      <SignupBand />
    </Fragment>
  );
}
export default Home;
