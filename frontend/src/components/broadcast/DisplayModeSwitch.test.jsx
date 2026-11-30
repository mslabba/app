import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import DisplayModeSwitch from './DisplayModeSwitch';

describe('DisplayModeSwitch', () => {
  it('renders both Player and Team Stats options', () => {
    const html = renderToStaticMarkup(
      <DisplayModeSwitch mode="player" onChange={() => {}} />
    );
    expect(html).toContain('Player');
    expect(html).toContain('Team Stats');
  });

  it('marks the current mode pressed and the other not', () => {
    const html = renderToStaticMarkup(
      <DisplayModeSwitch mode="teams" onChange={() => {}} />
    );
    // Buttons render in order Player, Team Stats, each with its
    // aria-pressed before its label — so the "true" sits between
    // the two labels when teams is the current mode.
    const playerIdx = html.indexOf('Player');
    const teamsIdx = html.indexOf('Team Stats');
    const trueIdx = html.indexOf('aria-pressed="true"');
    expect(html).toContain('aria-pressed="false"');
    expect(trueIdx).toBeGreaterThan(playerIdx);
    expect(trueIdx).toBeLessThan(teamsIdx);
  });

  it('disables both options while a switch is in flight', () => {
    const html = renderToStaticMarkup(
      <DisplayModeSwitch mode="player" busy onChange={() => {}} />
    );
    expect(html.match(/disabled/g).length).toBe(2);
  });
});
