/**
 * Display-board settings (issue #95) — organizer-only, per event.
 *
 * No such page existed before this: the boards always rendered the
 * Midnight look. The organizer picks one of three templates here; the
 * choice is stored on the Event record (PUT /auctions/:id/board-theme)
 * and both boards — organizer /display/:eventId and public
 * /live/:token/player — pick it up on their next poll, so it can be
 * changed mid-auction from the control room.
 */
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import axios from 'axios';
import AppShell from '@/components/AppShell';
import PageHeader from '@/components/PageHeader';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { ArrowLeft, Check, ExternalLink, MonitorPlay, Palette } from 'lucide-react';
import { useAuth } from '@/lib/AuthContext';
import { toast } from 'sonner';
import { BOARD_THEMES, getBoardTheme } from '@/lib/boardThemes';
import { cn } from '@/lib/utils';

const API = `${process.env.REACT_APP_BACKEND_URL}/api`;

function ThemePreview({ theme }) {
  return (
    <div
      className="relative overflow-hidden rounded-xl ring-1 ring-white/15"
      style={{ background: theme.shellBackground }}
      aria-hidden
    >
      <div className="flex items-center justify-between px-3 py-2">
        <span className="truncate text-xs font-bold text-white">Test Cup</span>
        <span className="rounded-full bg-white/10 px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider text-white/80 ring-1 ring-white/20">
          On the block
        </span>
      </div>
      <div className="flex items-center gap-3 px-3 pb-3">
        <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-lg bg-white/10 text-lg font-black text-white/70 ring-1 ring-white/15">
          A
        </div>
        <div className="min-w-0">
          <p className="truncate text-sm font-black text-white">Arjun Kumar</p>
          <p
            className="text-[10px] font-semibold uppercase tracking-[0.18em]"
            style={{ color: theme.accent }}
          >
            Current bid
          </p>
          <p
            className="text-xl font-black tabular-nums"
            style={{ color: theme.accent }}
          >
            ₹85,000
          </p>
        </div>
      </div>
    </div>
  );
}

const DisplayBoardSettings = () => {
  const { eventId } = useParams();
  const { token } = useAuth();
  const [event, setEvent] = useState(null);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState('midnight');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!eventId || !token) return undefined;
    let cancelled = false;
    (async () => {
      setLoading(true);
      try {
        const { data } = await axios.get(`${API}/auctions/${eventId}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (cancelled) return;
        setEvent(data);
        setSelected(getBoardTheme(data?.board_theme).id);
      } catch (err) {
        if (!cancelled) toast.error(err.response?.data?.detail || 'Failed to load auction');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [eventId, token]);

  const savedTheme = getBoardTheme(event?.board_theme).id;
  const dirty = selected !== savedTheme;

  const save = async () => {
    if (!dirty) return;
    setSaving(true);
    try {
      const { data } = await axios.put(
        `${API}/auctions/${eventId}/board-theme`,
        { board_theme: selected },
        { headers: { Authorization: `Bearer ${token}` } }
      );
      setEvent((e) => (e ? { ...e, board_theme: data?.board_theme || selected } : e));
      toast.success(`Display board set to ${getBoardTheme(selected).name}`);
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to save board theme');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <AppShell title="Display board">
        <div className="flex min-h-[40vh] items-center justify-center">
          <div className="h-10 w-10 animate-spin rounded-full border-2 border-white/20 border-t-white" />
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell title="Display board" subtitle={event?.name}>
      <div className="container mx-auto max-w-3xl px-4 py-8 sm:px-6">
        <PageHeader
          title="Display board"
          description="Colour template for the LED wall. Applies to the organizer board and the public live board — change it any time, even mid-auction."
          actions={
            <div className="flex flex-wrap gap-2">
              <Link to={`/admin/auction/${eventId}`}>
                <Button
                  variant="outline"
                  size="sm"
                  className="border-white/20 bg-white/5 text-white hover:bg-white/10"
                >
                  <ArrowLeft className="mr-1.5 h-4 w-4" />
                  Live control
                </Button>
              </Link>
              <a href={`/display/${eventId}`} target="_blank" rel="noreferrer">
                <Button
                  variant="outline"
                  size="sm"
                  className="border-white/20 bg-white/5 text-white hover:bg-white/10"
                >
                  <MonitorPlay className="mr-1.5 h-4 w-4" />
                  Open board
                  <ExternalLink className="ml-1 h-3 w-3 opacity-60" />
                </Button>
              </a>
            </div>
          }
        />

        <Card className="glass border-white/15">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-white">
              <Palette className="h-5 w-5 text-red-300" />
              Board template
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-3">
              {BOARD_THEMES.map((theme) => {
                const isSelected = selected === theme.id;
                const isSaved = savedTheme === theme.id;
                return (
                  <button
                    key={theme.id}
                    type="button"
                    onClick={() => setSelected(theme.id)}
                    aria-pressed={isSelected}
                    className={cn(
                      'rounded-2xl border p-3 text-left transition',
                      isSelected
                        ? 'border-white/70 bg-white/10 ring-2 ring-white/40'
                        : 'border-white/15 bg-white/5 hover:border-white/35 hover:bg-white/[0.07]'
                    )}
                  >
                    <ThemePreview theme={theme} />
                    <span className="mt-3 flex items-center justify-between gap-2">
                      <span className="text-sm font-bold text-white">{theme.name}</span>
                      <span className="flex items-center gap-1.5">
                        {isSaved && (
                          <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-bold text-emerald-300 ring-1 ring-emerald-400/40">
                            Current
                          </span>
                        )}
                        {isSelected && <Check className="h-4 w-4 text-white" />}
                      </span>
                    </span>
                    <span className="mt-1 block text-xs leading-snug text-white/55">
                      {theme.tagline}
                    </span>
                  </button>
                );
              })}
            </div>

            <p className="text-xs leading-relaxed text-white/45">
              The board also animates on its own: the player card slides in when
              a new player comes on the block, and the bid amount pops softly
              each time the bid moves. Animations stay restrained for the LED
              wall and switch off entirely for viewers who prefer reduced
              motion.
            </p>

            <div className="flex justify-end">
              <Button onClick={save} disabled={!dirty || saving}>
                {saving ? 'Saving…' : dirty ? 'Save board template' : 'Saved'}
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    </AppShell>
  );
};

export default DisplayBoardSettings;
