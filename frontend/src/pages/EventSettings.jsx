/**
 * Per-auction settings — rules, registration limits, payment, registration form.
 * Account-level bank details stay on /admin/settings.
 */
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import axios from 'axios';
import AppShell from '@/components/AppShell';
import PageHeader from '@/components/PageHeader';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Settings,
  Users,
  DollarSign,
  Gavel,
  Share2,
  Landmark,
  ArrowLeft,
  FormInput,
  Plus,
  Trash2,
  X,
  GripVertical,
  MonitorPlay,
  Copy,
  ExternalLink,
  TicketPercent,
  Upload,
  Hash,
  CreditCard,
} from 'lucide-react';
import { useAuth } from '@/lib/AuthContext';
import { toast } from 'sonner';
import {
  DEFAULT_BID_INCREMENT_TIERS,
  normalizeTiers,
  validateTiers,
} from '@/lib/bidIncrements';
import ImageUpload from '@/components/ImageUpload';
import PlayerCard from '@/components/PlayerCard';
import {
  PLAYER_CARD_CONFIG_FIELDS,
  PLAYER_CARD_TEMPLATES,
  SAMPLE_CARD_CURRENT_BID,
  SAMPLE_CARD_PLAYER,
  SAMPLE_STADIUM_PLAYER,
  STADIUM_CARD_THEMES,
  normalizePlayerCardConfig,
} from '@/lib/playerCardConfig';
import {
  FIELD_TYPES,
  CONDITION_OPS_DATE,
  CONDITION_OPS_VALUE,
  MAX_REGISTRATION_CATEGORIES,
  PRICING_TYPES,
  WHATSAPP_GROUP_LINK_ERROR,
  defaultRegistrationFormConfig,
  isValidWhatsappGroupLink,
  newCustomField,
  normalizeRegistrationCategories,
  registrationCategories,
  resolveRegistrationFormConfig,
  validateRegistrationCategories,
} from '@/lib/registrationFormConfig';

const API = `${process.env.REACT_APP_BACKEND_URL}/api`;

/**
 * Editor for a field's validation conditions (number/date fields only).
 * A condition is { kind: "value" | "date" | "age", op, value, message? } —
 * see lib/registrationFormConfig for how rules are enforced on the public form.
 */
const FieldConditionsEditor = ({ field, onChange }) => {
  if (!field.enabled || (field.type !== 'number' && field.type !== 'date')) return null;
  const conditions = Array.isArray(field.conditions) ? field.conditions : [];
  const isDate = field.type === 'date';

  const update = (idx, patch) =>
    onChange(conditions.map((c, i) => (i === idx ? { ...c, ...patch } : c)));
  const add = () =>
    onChange([
      ...conditions,
      isDate
        ? { kind: 'date', op: 'lt', value: '', message: '' }
        : { kind: 'value', op: 'lt', value: '', message: '' },
    ]);
  const remove = (idx) => onChange(conditions.filter((_, i) => i !== idx));

  const inputCls = 'border-white/20 bg-white/5 text-white placeholder:text-white/35 h-9';
  const selectCls = 'border-white/20 bg-white/5 text-white h-9';

  return (
    <div className="space-y-2 border-t border-white/10 pt-3">
      <p className="text-xs font-medium text-white/60">
        Conditions{' '}
        <span className="font-normal text-white/35">
          — a registration that breaks a rule is rejected with your message (or a default one).
        </span>
      </p>
      {conditions.map((cond, idx) => (
        <div key={idx} className="flex flex-wrap items-center gap-2">
          {isDate && (
            <Select
              value={cond.kind || 'date'}
              onValueChange={(v) => update(idx, { kind: v, op: 'lt', value: '' })}
            >
              <SelectTrigger className={`${selectCls} w-[132px]`}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="date">Date itself</SelectItem>
                <SelectItem value="age">Age in years</SelectItem>
              </SelectContent>
            </Select>
          )}
          <Select value={cond.op} onValueChange={(v) => update(idx, { op: v })}>
            <SelectTrigger className={`${selectCls} w-[132px]`}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {(cond.kind === 'date' ? CONDITION_OPS_DATE : CONDITION_OPS_VALUE).map((o) => (
                <SelectItem key={o.value} value={o.value}>
                  {o.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {cond.kind === 'date' ? (
            <Input
              type="date"
              value={cond.value || ''}
              onChange={(e) => update(idx, { value: e.target.value })}
              className={`${inputCls} w-[168px]`}
            />
          ) : (
            <Input
              type="number"
              value={cond.value ?? ''}
              onChange={(e) =>
                update(idx, { value: e.target.value === '' ? '' : Number(e.target.value) })
              }
              placeholder={cond.kind === 'age' ? 'Years' : 'Value'}
              className={`${inputCls} w-[110px]`}
            />
          )}
          <Input
            value={cond.message || ''}
            onChange={(e) => update(idx, { message: e.target.value })}
            placeholder="Custom error message (optional)"
            className={`${inputCls} min-w-[180px] flex-1`}
          />
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="text-white/50 hover:text-red-300"
            onClick={() => remove(idx)}
            aria-label="Remove condition"
          >
            <X className="h-4 w-4" />
          </Button>
        </div>
      ))}
      <Button
        type="button"
        size="sm"
        variant="outline"
        className="border-white/20 bg-white/5 text-white hover:bg-white/10"
        onClick={add}
      >
        <Plus className="mr-1.5 h-3.5 w-3.5" />
        Add condition
      </Button>
    </div>
  );
};

const emptyForm = () => ({
  name: '',
  date: '',
  description: '',
  logo_url: '',
  banner_url: '',
  rules: {
    min_squad_size: 11,
    max_squad_size: 18,
    min_bid_increment: 50000,
    timer_duration: 60,
    rtm_cards_per_team: 2,
    // Operator-bidding increment ladder (issue #94): +5k until 50k,
    // +10k until 100k, +20k after. Last tier is open-ended (up_to null).
    bid_increment_tiers: DEFAULT_BID_INCREMENT_TIERS.map((t) => ({ ...t })),
  },
  payment_settings: {
    collect_payment: false,
    registration_fee: null,
  },
  has_registration_limit: false,
  registration_limit: null,
  // Stored player serials (issue #91): first number assigned on approval.
  serial_starting_number: 1,
  // Player-card template (issue #92): which template fields show on
  // the LED-wall card and in the PDF export. Always normalized so the
  // preview and the save send the full toggle set.
  player_card_config: normalizePlayerCardConfig(null),
  registration_form_config: defaultRegistrationFormConfig(),
});

const EventSettings = () => {
  const { eventId } = useParams();
  const { token } = useAuth();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [formData, setFormData] = useState(emptyForm);
  const [customDraft, setCustomDraft] = useState(() => newCustomField());
  const [broadcastLinks, setBroadcastLinks] = useState(null);
  const [broadcastLoading, setBroadcastLoading] = useState(false);
  // Vouchers — managed through their own endpoints, not the settings PUT.
  const [vouchers, setVouchers] = useState([]);
  const [vouchersLoading, setVouchersLoading] = useState(false);
  const [vouchersUnavailable, setVouchersUnavailable] = useState(false);
  const [voucherDraft, setVoucherDraft] = useState({
    type: 'full',
    value: '',
    max_uses: '',
    expires_at: '',
    code: '',
    label: '',
  });
  const [creatingVoucher, setCreatingVoucher] = useState(false);
  const [editingVoucherId, setEditingVoucherId] = useState(null);
  const [editDraft, setEditDraft] = useState({ max_uses: '', expires_at: '', label: '' });
  const [voucherBusyId, setVoucherBusyId] = useState(null);
  // Registration categories (issue #57) — organizer-created, each with
  // a pricing rule. Saved with the form config in the settings PUT.
  const [categoryDraft, setCategoryDraft] = useState({
    name: '',
    pricing_type: 'flat',
    member_price: '',
    non_member_price: '',
    flat_price: '',
  });
  // Organizer member list (issue #57) — one list per organizer, shared
  // across all their events; managed through its own endpoints.
  const [membersInfo, setMembersInfo] = useState(null);
  const [membersUnavailable, setMembersUnavailable] = useState(false);
  const [membersUploading, setMembersUploading] = useState(false);
  const [membersResult, setMembersResult] = useState(null);
  const [memberName, setMemberName] = useState('');
  const [memberPhone, setMemberPhone] = useState('');
  const [addingMember, setAddingMember] = useState(false);

  useEffect(() => {
    if (!eventId || !token) return;
    let cancelled = false;
    (async () => {
      setLoading(true);
      try {
        const { data } = await axios.get(`${API}/auctions/${eventId}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (cancelled) return;
        setFormData({
          name: data.name || '',
          date: data.date || '',
          description: data.description || '',
          logo_url: data.logo_url || '',
          banner_url: data.banner_url || '',
          rules: {
            min_squad_size: data.rules?.min_squad_size ?? 11,
            max_squad_size: data.rules?.max_squad_size ?? 18,
            min_bid_increment: data.rules?.min_bid_increment ?? 50000,
            timer_duration: data.rules?.timer_duration ?? 60,
            rtm_cards_per_team: data.rules?.rtm_cards_per_team ?? 2,
            bid_increment_tiers: normalizeTiers(data.rules?.bid_increment_tiers),
          },
          payment_settings: {
            collect_payment: !!data.payment_settings?.collect_payment,
            registration_fee: data.payment_settings?.registration_fee ?? null,
          },
          has_registration_limit: !!data.has_registration_limit,
          registration_limit: data.registration_limit ?? null,
          serial_starting_number: data.serial_starting_number ?? 1,
          player_card_config: normalizePlayerCardConfig(data.player_card_config),
          registration_form_config: resolveRegistrationFormConfig(data),
        });
      } catch (err) {
        toast.error(err.response?.data?.detail || 'Failed to load auction settings');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [eventId, token]);

  const fields = formData.registration_form_config?.fields || [];

  const updateField = (id, patch) => {
    setFormData((prev) => ({
      ...prev,
      registration_form_config: {
        ...prev.registration_form_config,
        fields: (prev.registration_form_config?.fields || []).map((f) => {
          if (f.id !== id && f.key !== id) return f;
          if (f.locked) {
            return {
              ...f,
              ...patch,
              enabled: true,
              required: true,
              locked: true,
            };
          }
          return { ...f, ...patch };
        }),
      },
    }));
  };

  const removeCustomField = (id) => {
    setFormData((prev) => ({
      ...prev,
      registration_form_config: {
        ...prev.registration_form_config,
        fields: (prev.registration_form_config?.fields || []).filter(
          (f) => f.id !== id && f.key !== id
        ),
      },
    }));
  };

  const addCustomField = () => {
    if (!customDraft.label.trim()) {
      toast.error('Enter a label for the custom field');
      return;
    }
    if (customDraft.type === 'select' && !(customDraft.options || []).filter(Boolean).length) {
      toast.error('Add at least one dropdown option');
      return;
    }
    const field = {
      ...customDraft,
      label: customDraft.label.trim(),
      options: (customDraft.options || []).map((o) => String(o).trim()).filter(Boolean),
      enabled: true,
    };
    setFormData((prev) => ({
      ...prev,
      registration_form_config: {
        ...prev.registration_form_config,
        fields: [...(prev.registration_form_config?.fields || []), field],
      },
    }));
    setCustomDraft(newCustomField());
    toast.success(`Added “${field.label}”`);
  };

  // WhatsApp group link — a setting on the form config, not a field
  // players fill in. Spread the config so field edits never drop it.
  const updateWhatsappGroupLink = (value) => {
    setFormData((prev) => ({
      ...prev,
      registration_form_config: {
        ...prev.registration_form_config,
        whatsapp_group_link: value,
      },
    }));
  };

  // Registration categories (issue #57) — settings on the form config,
  // not fields. Every updater spreads the config so field edits never
  // drop the categories (the latent-drop trap the WhatsApp link hit).
  const categories = registrationCategories(formData.registration_form_config);

  const updateCategory = (id, patch) => {
    setFormData((prev) => ({
      ...prev,
      registration_form_config: {
        ...prev.registration_form_config,
        categories: registrationCategories(prev.registration_form_config).map((c) =>
          c.id === id ? { ...c, ...patch } : c
        ),
      },
    }));
  };

  const removeCategory = (id) => {
    setFormData((prev) => ({
      ...prev,
      registration_form_config: {
        ...prev.registration_form_config,
        categories: registrationCategories(prev.registration_form_config).filter(
          (c) => c.id !== id
        ),
      },
    }));
  };

  const addCategory = () => {
    const name = categoryDraft.name.trim();
    if (!name) {
      toast.error('Enter a category name');
      return;
    }
    if (categories.length >= MAX_REGISTRATION_CATEGORIES) {
      toast.error(`At most ${MAX_REGISTRATION_CATEGORIES} registration categories`);
      return;
    }
    const next = [
      ...categories,
      {
        id: `cat_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
        name,
        pricing_type: categoryDraft.pricing_type,
        member_price: categoryDraft.member_price,
        non_member_price: categoryDraft.non_member_price,
        flat_price: categoryDraft.flat_price,
      },
    ];
    const error = validateRegistrationCategories(next);
    if (error) {
      toast.error(error);
      return;
    }
    setFormData((prev) => ({
      ...prev,
      registration_form_config: {
        ...prev.registration_form_config,
        categories: next,
      },
    }));
    setCategoryDraft({
      name: '',
      pricing_type: 'flat',
      member_price: '',
      non_member_price: '',
      flat_price: '',
    });
    toast.success(`Added category “${name}”`);
  };

  /* ---------------- Organizer member list ---------------- */

  const fetchMembersInfo = async () => {
    if (!eventId || !token) return;
    try {
      const { data } = await axios.get(`${API}/auctions/${eventId}/members`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      setMembersUnavailable(false);
      setMembersInfo(data);
    } catch (err) {
      // A 404 means the member endpoints are not served yet (backend
      // still being built) — show a note instead of an error toast.
      if (err.response?.status === 404) {
        setMembersUnavailable(true);
        setMembersInfo(null);
      } else {
        toast.error(err.response?.data?.detail || 'Failed to load member list');
      }
    }
  };

  useEffect(() => {
    fetchMembersInfo();
  }, [eventId, token]);

  const uploadMembersFile = async (file) => {
    if (!file) return;
    setMembersUploading(true);
    setMembersResult(null);
    try {
      const body = new FormData();
      body.append('file', file);
      const { data } = await axios.post(
        `${API}/auctions/${eventId}/members/upload`,
        body,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      setMembersResult(data);
      setMembersInfo({ count: data.total ?? 0, updated_at: data.updated_at || null });
      toast.success(
        `Member list updated — ${data.imported} members imported` +
          (data.skipped ? `, ${data.skipped} rows skipped` : '')
      );
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to upload member list');
    } finally {
      setMembersUploading(false);
    }
  };

  const clearMembers = async () => {
    if (!window.confirm('Clear your whole member list? Members will then only count through prior registrations.')) {
      return;
    }
    try {
      const { data } = await axios.delete(`${API}/auctions/${eventId}/members`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      setMembersInfo(data);
      setMembersResult(null);
      toast.success('Member list cleared');
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to clear member list');
    }
  };

  const addMember = async (e) => {
    e.preventDefault();
    if (!memberName.trim() || !memberPhone.trim()) {
      toast.error('Enter the member name and mobile number');
      return;
    }
    setAddingMember(true);
    try {
      const { data } = await axios.post(
        `${API}/auctions/${eventId}/members`,
        { name: memberName.trim(), phone: memberPhone.trim() },
        { headers: { Authorization: `Bearer ${token}` } }
      );
      setMembersInfo({ count: data.count ?? 0, updated_at: data.updated_at || null });
      const addedName = memberName.trim();
      setMemberName('');
      setMemberPhone('');
      toast.success(
        data.added
          ? `${addedName} added to your member list`
          : `${addedName} is already in your list — name updated`
      );
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to add member');
    } finally {
      setAddingMember(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!formData.name.trim() || !formData.date) {
      toast.error('Name and date are required');
      return;
    }
    if (
      formData.has_registration_limit &&
      (!formData.registration_limit || formData.registration_limit < 1)
    ) {
      toast.error('Enter a valid maximum number of registrations');
      return;
    }
    // Stored player serials (issue #91): first number assigned on approval.
    if (
      formData.serial_starting_number != null &&
      (Number.isNaN(parseInt(formData.serial_starting_number, 10)) ||
        parseInt(formData.serial_starting_number, 10) < 1)
    ) {
      toast.error('Enter a valid starting serial number (1 or higher)');
      return;
    }
    if (
      formData.payment_settings.collect_payment &&
      (!formData.payment_settings.registration_fee ||
        formData.payment_settings.registration_fee < 1)
    ) {
      toast.error('Enter a valid registration fee amount');
      return;
    }

    const whatsappGroupLink = (
      formData.registration_form_config?.whatsapp_group_link || ''
    ).trim();
    if (!isValidWhatsappGroupLink(whatsappGroupLink)) {
      toast.error(WHATSAPP_GROUP_LINK_ERROR);
      return;
    }

    const categoriesError = validateRegistrationCategories(
      registrationCategories(formData.registration_form_config)
    );
    if (categoriesError) {
      toast.error(categoriesError);
      return;
    }

    const formConfig = {
      whatsapp_group_link: whatsappGroupLink || null,
      categories: normalizeRegistrationCategories(
        registrationCategories(formData.registration_form_config)
      ),
      fields: (formData.registration_form_config?.fields || []).map((f) => ({
        id: f.id,
        key: f.key,
        label: f.label,
        type: f.type,
        enabled: !!f.enabled,
        required: !!f.required,
        builtin: !!f.builtin,
        locked: !!f.locked,
        placeholder: f.placeholder || null,
        options: f.options || [],
        conditions: (f.conditions || [])
          .filter((c) => c && c.op && c.value !== '' && c.value !== null && c.value !== undefined)
          .map((c) => ({
            kind: c.kind || (f.type === 'date' ? 'date' : 'value'),
            op: c.op,
            value: c.value,
            message: c.message?.trim() || null,
          })),
      })),
    };

    // Operator-bidding increment ladder (issue #94): parse the editor
    // rows; the last tier is always open-ended (up_to null).
    const bidIncrementTiers = (formData.rules.bid_increment_tiers || []).map(
      (t, i, arr) => ({
        up_to:
          i === arr.length - 1
            ? null
            : t.up_to === '' || t.up_to === null || t.up_to === undefined
              ? null
              : parseInt(t.up_to, 10),
        increment: parseInt(t.increment, 10),
      })
    );
    try {
      validateTiers(bidIncrementTiers);
    } catch (err) {
      toast.error(`Bid increment tiers: ${err.message}`);
      return;
    }

    setSaving(true);
    try {
      await axios.put(
        `${API}/auctions/${eventId}`,
        {
          name: formData.name.trim(),
          date: formData.date,
          description: formData.description || null,
          logo_url: formData.logo_url || null,
          banner_url: formData.banner_url || null,
          rules: {
            min_squad_size: parseInt(formData.rules.min_squad_size, 10) || 11,
            max_squad_size: parseInt(formData.rules.max_squad_size, 10) || 18,
            min_bid_increment: parseInt(formData.rules.min_bid_increment, 10) || 50000,
            timer_duration: parseInt(formData.rules.timer_duration, 10) || 60,
            rtm_cards_per_team: parseInt(formData.rules.rtm_cards_per_team, 10) || 2,
            bid_increment_tiers: bidIncrementTiers,
          },
          payment_settings: {
            collect_payment: !!formData.payment_settings.collect_payment,
            registration_fee: formData.payment_settings.collect_payment
              ? parseInt(formData.payment_settings.registration_fee, 10)
              : null,
          },
          has_registration_limit: !!formData.has_registration_limit,
          registration_limit: formData.has_registration_limit
            ? parseInt(formData.registration_limit, 10)
            : null,
          serial_starting_number:
            parseInt(formData.serial_starting_number, 10) || 1,
          player_card_config: normalizePlayerCardConfig(formData.player_card_config),
          registration_form_config: formConfig,
        },
        { headers: { Authorization: `Bearer ${token}` } }
      );
      toast.success('Auction settings saved');
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to save settings');
    } finally {
      setSaving(false);
    }
  };

  const copyRegistrationLink = () => {
    const url = `${window.location.origin}/auctions/${eventId}/register`;
    navigator.clipboard.writeText(url).then(
      () => toast.success('Registration link copied'),
      () => toast.error('Could not copy link')
    );
  };

  const generateBroadcastLinks = async () => {
    setBroadcastLoading(true);
    try {
      const { data } = await axios.post(
        `${API}/events/${eventId}/generate-broadcast-link`,
        {},
        { headers: { Authorization: `Bearer ${token}` } }
      );
      // Prefer current origin for local OBS
      const origin = window.location.origin;
      const links = {
        token: data.token,
        expires_at: data.expires_at,
        player_url: `${origin}/live/${data.token}/player`,
        teams_url: `${origin}/live/${data.token}/teams`,
      };
      setBroadcastLinks(links);
      toast.success('Broadcast links ready');
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to generate broadcast links');
    } finally {
      setBroadcastLoading(false);
    }
  };

  const copyText = (label, text) => {
    navigator.clipboard.writeText(text).then(
      () => toast.success(`${label} copied`),
      () => toast.error('Could not copy')
    );
  };

  /* ---------------- Vouchers ---------------- */

  const fetchVouchers = async () => {
    if (!eventId || !token) return;
    setVouchersLoading(true);
    try {
      const { data } = await axios.get(`${API}/auctions/${eventId}/vouchers`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      setVouchersUnavailable(false);
      setVouchers(Array.isArray(data) ? data : data.vouchers || []);
    } catch (err) {
      // A 404 means the voucher endpoints are not served yet (backend still
      // being built) — show a note in the section instead of an error toast.
      if (err.response?.status === 404) {
        setVouchersUnavailable(true);
        setVouchers([]);
      } else {
        toast.error(err.response?.data?.detail || 'Failed to load vouchers');
      }
    } finally {
      setVouchersLoading(false);
    }
  };

  useEffect(() => {
    fetchVouchers();
  }, [eventId, token]);

  const describeVoucher = (v) => {
    if (v.type === 'full') return 'Free';
    if (v.type === 'percent') return `${v.value}% off`;
    if (v.type === 'fixed') return `₹${Number(v.value || 0).toLocaleString('en-IN')} off`;
    return v.type || '';
  };

  const createVoucher = async () => {
    const type = voucherDraft.type;
    let value = null;
    if (type === 'percent') {
      value = parseInt(voucherDraft.value, 10);
      if (!value || value < 1 || value > 99) {
        toast.error('Enter a percent between 1 and 99');
        return;
      }
    }
    if (type === 'fixed') {
      value = parseInt(voucherDraft.value, 10);
      if (!value || value < 1) {
        toast.error('Enter a fixed discount of at least ₹1');
        return;
      }
    }
    const code = voucherDraft.code.trim().toUpperCase();
    if (code && !/^[A-Z0-9-]{4,20}$/.test(code)) {
      toast.error('Custom code must be 4–20 characters: letters, numbers and hyphens only');
      return;
    }
    const maxUses =
      voucherDraft.max_uses === '' ? null : parseInt(voucherDraft.max_uses, 10);
    if (maxUses !== null && (!maxUses || maxUses < 1)) {
      toast.error('Max uses must be at least 1, or blank for unlimited');
      return;
    }

    setCreatingVoucher(true);
    try {
      const body = { type };
      if (value !== null) body.value = value;
      if (maxUses !== null) body.max_uses = maxUses;
      if (voucherDraft.expires_at) body.expires_at = voucherDraft.expires_at;
      if (code) body.code = code;
      if (voucherDraft.label.trim()) body.label = voucherDraft.label.trim();
      const { data } = await axios.post(`${API}/auctions/${eventId}/vouchers`, body, {
        headers: { Authorization: `Bearer ${token}` },
      });
      toast.success(`Voucher ${data?.code || code || ''} created`);
      setVoucherDraft({ type: 'full', value: '', max_uses: '', expires_at: '', code: '', label: '' });
      fetchVouchers();
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to create voucher');
    } finally {
      setCreatingVoucher(false);
    }
  };

  const toggleVoucherActive = async (v) => {
    setVoucherBusyId(v.id);
    try {
      const { data } = await axios.patch(
        `${API}/auctions/${eventId}/vouchers/${v.id}`,
        { active: !v.active },
        { headers: { Authorization: `Bearer ${token}` } }
      );
      setVouchers((prev) =>
        prev.map((x) => (x.id === v.id ? { ...x, ...(data || {}), active: !v.active } : x))
      );
      toast.success(v.active ? 'Voucher deactivated' : 'Voucher activated');
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to update voucher');
    } finally {
      setVoucherBusyId(null);
    }
  };

  const startVoucherEdit = (v) => {
    setEditingVoucherId(v.id);
    setEditDraft({
      max_uses: v.max_uses ?? '',
      expires_at: v.expires_at ? String(v.expires_at).slice(0, 10) : '',
      label: v.label || '',
    });
  };

  const saveVoucherEdit = async (v) => {
    const maxUses = editDraft.max_uses === '' ? null : parseInt(editDraft.max_uses, 10);
    if (maxUses !== null && (!maxUses || maxUses < 1)) {
      toast.error('Max uses must be at least 1, or blank for unlimited');
      return;
    }
    setVoucherBusyId(v.id);
    try {
      const { data } = await axios.patch(
        `${API}/auctions/${eventId}/vouchers/${v.id}`,
        {
          max_uses: maxUses,
          expires_at: editDraft.expires_at || null,
          label: editDraft.label.trim() || null,
        },
        { headers: { Authorization: `Bearer ${token}` } }
      );
      setVouchers((prev) => prev.map((x) => (x.id === v.id ? { ...x, ...(data || {}) } : x)));
      setEditingVoucherId(null);
      toast.success('Voucher updated');
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to update voucher');
    } finally {
      setVoucherBusyId(null);
    }
  };

  const deleteVoucher = async (v) => {
    if ((v.used_count || 0) > 0) return; // Used codes can only be deactivated.
    if (!window.confirm(`Delete voucher ${v.code}? This cannot be undone.`)) return;
    setVoucherBusyId(v.id);
    try {
      await axios.delete(`${API}/auctions/${eventId}/vouchers/${v.id}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      setVouchers((prev) => prev.filter((x) => x.id !== v.id));
      toast.success('Voucher deleted');
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to delete voucher');
    } finally {
      setVoucherBusyId(null);
    }
  };

  if (loading) {
    return (
      <AppShell title="Auction settings">
        <div className="flex min-h-[40vh] items-center justify-center">
          <div className="h-10 w-10 animate-spin rounded-full border-2 border-white/20 border-t-white" />
        </div>
      </AppShell>
    );
  }

  const builtinFields = fields.filter((f) => f.builtin);
  const customFields = fields.filter((f) => !f.builtin);

  return (
    <AppShell title="Auction settings" subtitle={formData.name}>
      <div className="container mx-auto max-w-3xl px-4 py-8 sm:px-6">
        <PageHeader
          title="Auction settings"
          description="Rules, registration form fields, limits, and payment for this auction"
          actions={
            <div className="flex flex-wrap gap-2">
              <Link to="/admin/events">
                <Button
                  variant="outline"
                  size="sm"
                  className="border-white/20 bg-white/5 text-white hover:bg-white/10"
                >
                  <ArrowLeft className="mr-1.5 h-4 w-4" />
                  All auctions
                </Button>
              </Link>
              <Link to="/admin/settings">
                <Button
                  variant="outline"
                  size="sm"
                  className="border-white/20 bg-white/5 text-white hover:bg-white/10"
                >
                  <Landmark className="mr-1.5 h-4 w-4" />
                  Bank settings
                </Button>
              </Link>
            </div>
          }
        />

        <form onSubmit={handleSubmit} className="space-y-6">
          {/* Basics */}
          <Card className="glass border-white/15">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-white">
                <Settings className="h-5 w-5 text-red-300" />
                Auction details
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <Label className="text-white/80">Name</Label>
                <Input
                  value={formData.name}
                  onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                  required
                  className="border-white/20 bg-white/5 text-white"
                />
              </div>
              <div className="space-y-2">
                <Label className="text-white/80">Date</Label>
                <Input
                  type="date"
                  value={formData.date}
                  onChange={(e) => setFormData({ ...formData, date: e.target.value })}
                  required
                  className="border-white/20 bg-white/5 text-white"
                />
              </div>
              <div className="space-y-2">
                <Label className="text-white/80">Description</Label>
                <Textarea
                  rows={3}
                  value={formData.description}
                  onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                  className="border-white/20 bg-white/5 text-white"
                />
              </div>

              <div className="border-t border-white/10 pt-4">
                <h3 className="mb-3 text-sm font-semibold text-white/90">Auction images</h3>
                <p className="mb-3 text-xs text-white/50">
                  Logo appears on live control, public registration, and broadcast boards. Banner is optional.
                </p>
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <div className="rounded-xl border border-white/10 bg-white/5 p-3">
                    <ImageUpload
                      label="Auction logo"
                      variant="dark"
                      value={formData.logo_url}
                      onChange={(url) => setFormData({ ...formData, logo_url: url })}
                      placeholder="Upload logo or enter URL"
                      sampleType={{ type: 'events', subtype: 'logos' }}
                    />
                  </div>
                  <div className="rounded-xl border border-white/10 bg-white/5 p-3">
                    <ImageUpload
                      label="Auction banner"
                      variant="dark"
                      value={formData.banner_url}
                      onChange={(url) => setFormData({ ...formData, banner_url: url })}
                      placeholder="Upload banner or enter URL"
                      sampleType={{ type: 'events', subtype: 'banners' }}
                    />
                  </div>
                </div>
              </div>

              <Button
                type="button"
                variant="outline"
                size="sm"
                className="border-amber-400/25 bg-amber-500/10 text-amber-100 hover:bg-amber-500/20"
                onClick={copyRegistrationLink}
              >
                <Share2 className="mr-2 h-4 w-4" />
                Copy public registration link
              </Button>
            </CardContent>
          </Card>

          {/* OBS / vMix broadcast links */}
          <Card className="glass border-white/15" data-testid="broadcast-links">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-white">
                <MonitorPlay className="h-5 w-5 text-red-300" />
                Live broadcast screens
              </CardTitle>
              <p className="text-sm text-white/55">
                Public read-only URLs for OBS / vMix. No login. Open in a browser source at 1920×1080.
              </p>
            </CardHeader>
            <CardContent className="space-y-3">
              <Button
                type="button"
                className="bg-red-600 text-white hover:bg-red-700"
                disabled={broadcastLoading}
                onClick={generateBroadcastLinks}
              >
                {broadcastLoading ? 'Generating…' : 'Generate broadcast links'}
              </Button>
              {broadcastLinks && (
                <div className="space-y-2 rounded-xl border border-white/10 bg-white/5 p-3 text-sm">
                  <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
                    <span className="min-w-0 truncate text-white/80">
                      Player:{' '}
                      <a
                        href={broadcastLinks.player_url}
                        target="_blank"
                        rel="noreferrer"
                        className="text-red-300 hover:underline"
                      >
                        {broadcastLinks.player_url}
                      </a>
                    </span>
                    <div className="flex shrink-0 gap-1">
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="text-white/70"
                        onClick={() => copyText('Player URL', broadcastLinks.player_url)}
                      >
                        <Copy className="h-3.5 w-3.5" />
                      </Button>
                      <a href={broadcastLinks.player_url} target="_blank" rel="noreferrer">
                        <Button type="button" size="sm" variant="ghost" className="text-white/70">
                          <ExternalLink className="h-3.5 w-3.5" />
                        </Button>
                      </a>
                    </div>
                  </div>
                  <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
                    <span className="min-w-0 truncate text-white/80">
                      Teams:{' '}
                      <a
                        href={broadcastLinks.teams_url}
                        target="_blank"
                        rel="noreferrer"
                        className="text-red-300 hover:underline"
                      >
                        {broadcastLinks.teams_url}
                      </a>
                    </span>
                    <div className="flex shrink-0 gap-1">
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="text-white/70"
                        onClick={() => copyText('Teams URL', broadcastLinks.teams_url)}
                      >
                        <Copy className="h-3.5 w-3.5" />
                      </Button>
                      <a href={broadcastLinks.teams_url} target="_blank" rel="noreferrer">
                        <Button type="button" size="sm" variant="ghost" className="text-white/70">
                          <ExternalLink className="h-3.5 w-3.5" />
                        </Button>
                      </a>
                    </div>
                  </div>
                  {broadcastLinks.expires_at && (
                    <p className="text-xs text-white/40">
                      Expires {new Date(broadcastLinks.expires_at).toLocaleString()}
                    </p>
                  )}
                </div>
              )}
            </CardContent>
          </Card>

          {/* Registration form builder */}
          <Card className="glass border-white/15" data-testid="registration-form-builder">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-white">
                <FormInput className="h-5 w-5 text-red-300" />
                Registration form
              </CardTitle>
              <p className="text-sm text-white/55">
                Full name and mobile are always included. Turn on optional fields or add your own.
              </p>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                {builtinFields.map((field) => (
                  <div
                    key={field.id}
                    className="space-y-3 rounded-xl border border-white/10 bg-white/5 px-3 py-3"
                  >
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                      <div className="min-w-0 flex-1">
                        <p className="font-medium text-white">
                          {field.label}
                          {field.locked && (
                            <span className="ml-2 text-[10px] font-semibold uppercase tracking-wide text-white/40">
                              always on
                            </span>
                          )}
                        </p>
                        <p className="text-xs text-white/45">
                          {FIELD_TYPES.find((t) => t.value === field.type)?.label || field.type}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-4">
                        <label className="flex items-center gap-2 text-xs text-white/70">
                          <Switch
                            checked={!!field.enabled}
                            disabled={!!field.locked}
                            onCheckedChange={(checked) =>
                              updateField(field.id, {
                                enabled: checked,
                                required: checked ? field.required : false,
                              })
                            }
                          />
                          Show
                        </label>
                        <label className="flex items-center gap-2 text-xs text-white/70">
                          <Switch
                            checked={!!field.required}
                            disabled={!!field.locked || !field.enabled}
                            onCheckedChange={(checked) =>
                              updateField(field.id, { required: checked })
                            }
                          />
                          Required
                        </label>
                      </div>
                    </div>
                    <FieldConditionsEditor
                      field={field}
                      onChange={(conditions) => updateField(field.id, { conditions })}
                    />
                  </div>
                ))}
              </div>

              {customFields.length > 0 && (
                <div className="space-y-2 border-t border-white/10 pt-4">
                  <p className="text-sm font-medium text-white/80">Custom fields</p>
                  {customFields.map((field) => (
                    <div
                      key={field.id}
                      className="space-y-3 rounded-xl border border-white/10 bg-white/5 px-3 py-3"
                    >
                      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                      <div className="flex min-w-0 items-start gap-2">
                        <GripVertical className="mt-0.5 h-4 w-4 shrink-0 text-white/25" />
                        <div>
                          <p className="font-medium text-white">{field.label}</p>
                          <p className="text-xs text-white/45">
                            {FIELD_TYPES.find((t) => t.value === field.type)?.label || field.type}
                            {field.type === 'select' && field.options?.length
                              ? ` · ${field.options.join(', ')}`
                              : ''}
                          </p>
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-3">
                        <label className="flex items-center gap-2 text-xs text-white/70">
                          <Switch
                            checked={!!field.enabled}
                            onCheckedChange={(checked) =>
                              updateField(field.id, {
                                enabled: checked,
                                required: checked ? field.required : false,
                              })
                            }
                          />
                          Show
                        </label>
                        <label className="flex items-center gap-2 text-xs text-white/70">
                          <Switch
                            checked={!!field.required}
                            disabled={!field.enabled}
                            onCheckedChange={(checked) =>
                              updateField(field.id, { required: checked })
                            }
                          />
                          Required
                        </label>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="text-white/50 hover:text-red-300"
                          onClick={() => removeCustomField(field.id)}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                      </div>
                      <FieldConditionsEditor
                        field={field}
                        onChange={(conditions) => updateField(field.id, { conditions })}
                      />
                    </div>
                  ))}
                </div>
              )}

              <div className="space-y-3 rounded-xl border border-dashed border-white/15 p-4">
                <p className="text-sm font-medium text-white">Add custom field</p>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5 sm:col-span-2">
                    <Label className="text-white/70">Field label</Label>
                    <Input
                      value={customDraft.label}
                      onChange={(e) =>
                        setCustomDraft({ ...customDraft, label: e.target.value })
                      }
                      placeholder="e.g. Jersey size"
                      className="border-white/20 bg-white/5 text-white placeholder:text-white/35"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-white/70">Field type</Label>
                    <Select
                      value={customDraft.type}
                      onValueChange={(value) =>
                        setCustomDraft({ ...customDraft, type: value })
                      }
                    >
                      <SelectTrigger className="border-white/20 bg-white/5 text-white">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {FIELD_TYPES.map((t) => (
                          <SelectItem key={t.value} value={t.value}>
                            {t.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  {customDraft.type === 'select' && (
                    <div className="space-y-1.5 sm:col-span-2">
                      <Label className="text-white/70">
                        Dropdown options (comma-separated)
                      </Label>
                      <Input
                        value={(customDraft.options || []).join(', ')}
                        onChange={(e) =>
                          setCustomDraft({
                            ...customDraft,
                            options: e.target.value.split(',').map((s) => s.trim()),
                          })
                        }
                        placeholder="S, M, L, XL"
                        className="border-white/20 bg-white/5 text-white placeholder:text-white/35"
                      />
                    </div>
                  )}
                </div>
                <Button
                  type="button"
                  variant="outline"
                  className="border-white/20 bg-white/5 text-white hover:bg-white/10"
                  onClick={addCustomField}
                >
                  <Plus className="mr-1.5 h-4 w-4" />
                  Add field
                </Button>
              </div>

              <div className="space-y-1.5 border-t border-white/10 pt-4">
                <Label className="text-white/70">WhatsApp group link (optional)</Label>
                <Input
                  value={formData.registration_form_config?.whatsapp_group_link || ''}
                  onChange={(e) => updateWhatsappGroupLink(e.target.value)}
                  placeholder="https://chat.whatsapp.com/…"
                  className="border-white/20 bg-white/5 text-white placeholder:text-white/35"
                />
                <p className="text-xs text-white/45">
                  Confirmed players will see a Join WhatsApp group button on their registration
                  ticket. Leave empty for no group link.
                </p>
              </div>

              {/* Registration categories (issue #57) — the base fee applies
                  unless a category changes it. Players pick a category on
                  the public form; the price is computed server-side. */}
              <div className="space-y-3 border-t border-white/10 pt-4">
                <div>
                  <p className="text-sm font-medium text-white">Registration categories (optional)</p>
                  <p className="text-xs text-white/45">
                    Create your own categories — each with its own price rule. Without any
                    categories, everyone pays the base registration fee.
                  </p>
                </div>
                {categories.map((cat) => (
                  <div
                    key={cat.id}
                    className="space-y-3 rounded-xl border border-white/10 bg-white/5 px-3 py-3"
                  >
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div className="space-y-1.5">
                        <Label className="text-white/70">Category name</Label>
                        <Input
                          value={cat.name || ''}
                          onChange={(e) => updateCategory(cat.id, { name: e.target.value })}
                          placeholder="e.g. Gentswear retailer"
                          className="border-white/20 bg-white/5 text-white placeholder:text-white/35"
                        />
                      </div>
                      <div className="space-y-1.5">
                        <Label className="text-white/70">Pricing rule</Label>
                        <Select
                          value={cat.pricing_type || 'flat'}
                          onValueChange={(value) =>
                            updateCategory(cat.id, { pricing_type: value })
                          }
                        >
                          <SelectTrigger className="border-white/20 bg-white/5 text-white">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {PRICING_TYPES.map((t) => (
                              <SelectItem key={t.value} value={t.value}>
                                {t.label}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                      {cat.pricing_type === 'flat' && (
                        <div className="space-y-1.5">
                          <Label className="text-white/70">Price (₹)</Label>
                          <Input
                            type="number"
                            min={0}
                            value={cat.flat_price ?? ''}
                            onChange={(e) => updateCategory(cat.id, { flat_price: e.target.value })}
                            placeholder="e.g. 7500"
                            className="border-white/20 bg-white/5 text-white placeholder:text-white/35"
                          />
                        </div>
                      )}
                      {cat.pricing_type === 'member_tiered' && (
                        <>
                          <div className="space-y-1.5">
                            <Label className="text-white/70">Member price (₹)</Label>
                            <Input
                              type="number"
                              min={0}
                              value={cat.member_price ?? ''}
                              onChange={(e) => updateCategory(cat.id, { member_price: e.target.value })}
                              placeholder="e.g. 5000"
                              className="border-white/20 bg-white/5 text-white placeholder:text-white/35"
                            />
                          </div>
                          <div className="space-y-1.5">
                            <Label className="text-white/70">Non-member price (₹)</Label>
                            <Input
                              type="number"
                              min={0}
                              value={cat.non_member_price ?? ''}
                              onChange={(e) => updateCategory(cat.id, { non_member_price: e.target.value })}
                              placeholder="e.g. 6000"
                              className="border-white/20 bg-white/5 text-white placeholder:text-white/35"
                            />
                          </div>
                        </>
                      )}
                      {cat.pricing_type === 'voucher' && (
                        <p className="text-xs text-white/45 sm:col-span-2">
                          Pays the base fee, minus any voucher they enter — a full voucher
                          makes it free, no voucher pays the base fee.
                        </p>
                      )}
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="text-white/50 hover:text-red-300"
                      onClick={() => removeCategory(cat.id)}
                    >
                      <Trash2 className="mr-1.5 h-4 w-4" /> Remove category
                    </Button>
                  </div>
                ))}
                <div className="space-y-3 rounded-xl border border-dashed border-white/15 p-4">
                  <p className="text-sm font-medium text-white">Add category</p>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label className="text-white/70">Category name</Label>
                      <Input
                        value={categoryDraft.name}
                        onChange={(e) =>
                          setCategoryDraft({ ...categoryDraft, name: e.target.value })
                        }
                        placeholder="e.g. Textile owner"
                        className="border-white/20 bg-white/5 text-white placeholder:text-white/35"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label className="text-white/70">Pricing rule</Label>
                      <Select
                        value={categoryDraft.pricing_type}
                        onValueChange={(value) =>
                          setCategoryDraft({ ...categoryDraft, pricing_type: value })
                        }
                      >
                        <SelectTrigger className="border-white/20 bg-white/5 text-white">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {PRICING_TYPES.map((t) => (
                            <SelectItem key={t.value} value={t.value}>
                              {t.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    {categoryDraft.pricing_type === 'flat' && (
                      <div className="space-y-1.5">
                        <Label className="text-white/70">Price (₹)</Label>
                        <Input
                          type="number"
                          min={0}
                          value={categoryDraft.flat_price}
                          onChange={(e) =>
                            setCategoryDraft({ ...categoryDraft, flat_price: e.target.value })
                          }
                          placeholder="e.g. 7500"
                          className="border-white/20 bg-white/5 text-white placeholder:text-white/35"
                        />
                      </div>
                    )}
                    {categoryDraft.pricing_type === 'member_tiered' && (
                      <>
                        <div className="space-y-1.5">
                          <Label className="text-white/70">Member price (₹)</Label>
                          <Input
                            type="number"
                            min={0}
                            value={categoryDraft.member_price}
                            onChange={(e) =>
                              setCategoryDraft({ ...categoryDraft, member_price: e.target.value })
                            }
                            placeholder="e.g. 5000"
                            className="border-white/20 bg-white/5 text-white placeholder:text-white/35"
                          />
                        </div>
                        <div className="space-y-1.5">
                          <Label className="text-white/70">Non-member price (₹)</Label>
                          <Input
                            type="number"
                            min={0}
                            value={categoryDraft.non_member_price}
                            onChange={(e) =>
                              setCategoryDraft({ ...categoryDraft, non_member_price: e.target.value })
                            }
                            placeholder="e.g. 6000"
                            className="border-white/20 bg-white/5 text-white placeholder:text-white/35"
                          />
                        </div>
                      </>
                    )}
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    className="border-white/20 bg-white/5 text-white hover:bg-white/10"
                    onClick={addCategory}
                  >
                    <Plus className="mr-1.5 h-4 w-4" /> Add category
                  </Button>
                </div>
              </div>

              {/* Organizer member list (issue #57) — one list per organizer,
                  shared across all their events. Members pay the member
                  price; anyone who registered in one of your events before
                  also counts as a member, with no upload needed. */}
              <div className="space-y-3 border-t border-white/10 pt-4">
                <div>
                  <p className="text-sm font-medium text-white">Member list (optional)</p>
                  <p className="text-xs text-white/45">
                    Upload an Excel sheet of members (name, phone, plus any other details).
                    Shared across all your events — uploading replaces your current list.
                  </p>
                </div>
                {membersUnavailable ? (
                  <p className="text-sm text-white/60">
                    Member list upload is not available yet — the server does not serve
                    member endpoints for this event.
                  </p>
                ) : (
                  <>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <p className="text-sm text-white/80">
                        {membersInfo
                          ? `${membersInfo.count} member${membersInfo.count === 1 ? '' : 's'} in your list` +
                            (membersInfo.updated_at
                              ? ` · updated ${new Date(membersInfo.updated_at).toLocaleDateString()}`
                              : '')
                          : 'Loading member list…'}
                      </p>
                      {membersInfo && (
                        <Link
                          to={`/admin/events/${eventId}/members`}
                          className="text-sm font-medium text-red-300 hover:text-red-200"
                        >
                          Manage →
                        </Link>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-3">
                      <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-white/20 bg-white/5 px-4 py-2 text-sm font-medium text-white hover:bg-white/10">
                        <Upload className="h-4 w-4" />
                        {membersUploading ? 'Uploading…' : 'Upload Excel (.xlsx)'}
                        <input
                          type="file"
                          accept=".xlsx,.xls"
                          className="hidden"
                          disabled={membersUploading}
                          onChange={(e) => {
                            uploadMembersFile(e.target.files?.[0]);
                            e.target.value = '';
                          }}
                        />
                      </label>
                      {membersInfo && membersInfo.count > 0 && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="text-white/50 hover:text-red-300"
                          onClick={clearMembers}
                        >
                          <Trash2 className="mr-1.5 h-4 w-4" /> Clear list
                        </Button>
                      )}
                    </div>
                    {/* Add one member by hand — name + mobile only. Appends
                        to the list (unlike the Excel upload, which replaces
                        it); the count above goes up by one. */}
                    <form onSubmit={addMember} className="flex flex-wrap items-end gap-3">
                      <div className="min-w-[170px] flex-1 space-y-1.5">
                        <Label className="text-white/70">Name</Label>
                        <Input
                          value={memberName}
                          onChange={(e) => setMemberName(e.target.value)}
                          placeholder="e.g. Rashid Lalu"
                          disabled={addingMember}
                          className="border-white/20 bg-white/5 text-white placeholder:text-white/35"
                        />
                      </div>
                      <div className="min-w-[170px] flex-1 space-y-1.5">
                        <Label className="text-white/70">Mobile number</Label>
                        <Input
                          value={memberPhone}
                          onChange={(e) => setMemberPhone(e.target.value)}
                          placeholder="e.g. 9876543210"
                          inputMode="tel"
                          disabled={addingMember}
                          className="border-white/20 bg-white/5 text-white placeholder:text-white/35"
                        />
                      </div>
                      <Button
                        type="submit"
                        disabled={addingMember}
                        className="bg-red-600 text-white hover:bg-red-500"
                      >
                        <Plus className="mr-1.5 h-4 w-4" />
                        {addingMember ? 'Adding…' : 'Add member'}
                      </Button>
                    </form>
                    {membersResult && (
                      <div className="rounded-xl border border-white/10 bg-white/5 px-3 py-3 text-sm text-white/80">
                        <p>
                          Imported {membersResult.imported} member
                          {membersResult.imported === 1 ? '' : 's'}
                          {membersResult.skipped > 0 && ` · ${membersResult.skipped} row${membersResult.skipped === 1 ? '' : 's'} skipped`}
                        </p>
                        {(membersResult.errors || []).length > 0 && (
                          <ul className="mt-2 list-disc space-y-0.5 pl-5 text-xs text-amber-200/80">
                            {membersResult.errors.map((err) => (
                              <li key={err}>{err}</li>
                            ))}
                          </ul>
                        )}
                      </div>
                    )}
                  </>
                )}
              </div>
            </CardContent>
          </Card>

          {/* Rules */}
          <Card className="glass border-white/15">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-white">
                <Gavel className="h-5 w-5 text-red-300" />
                Auction rules
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label className="text-white/80">Min squad size</Label>
                  <Input
                    type="number"
                    min={1}
                    value={formData.rules.min_squad_size}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        rules: { ...formData.rules, min_squad_size: e.target.value },
                      })
                    }
                    className="border-white/20 bg-white/5 text-white"
                  />
                </div>
                <div className="space-y-2">
                  <Label className="text-white/80">Max squad size</Label>
                  <Input
                    type="number"
                    min={1}
                    value={formData.rules.max_squad_size}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        rules: { ...formData.rules, max_squad_size: e.target.value },
                      })
                    }
                    className="border-white/20 bg-white/5 text-white"
                  />
                </div>
                <div className="space-y-2">
                  <Label className="text-white/80">Min bid increment</Label>
                  <Input
                    type="number"
                    min={1}
                    value={formData.rules.min_bid_increment}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        rules: { ...formData.rules, min_bid_increment: e.target.value },
                      })
                    }
                    className="border-white/20 bg-white/5 text-white"
                  />
                </div>
                <div className="space-y-2">
                  <Label className="text-white/80">Timer (seconds)</Label>
                  <Input
                    type="number"
                    min={5}
                    value={formData.rules.timer_duration}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        rules: { ...formData.rules, timer_duration: e.target.value },
                      })
                    }
                    className="border-white/20 bg-white/5 text-white"
                  />
                </div>
                <div className="space-y-2">
                  <Label className="text-white/80">RTM cards per team</Label>
                  <Input
                    type="number"
                    min={0}
                    value={formData.rules.rtm_cards_per_team}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        rules: { ...formData.rules, rtm_cards_per_team: e.target.value },
                      })
                    }
                    className="border-white/20 bg-white/5 text-white"
                  />
                </div>
              </div>

              {/* Operator-bidding increment ladder (issue #94) */}
              <div className="mt-6 space-y-3 border-t border-white/10 pt-4">
                <div>
                  <Label className="text-white/80">Bid increment tiers</Label>
                  <p className="mt-1 text-xs text-white/45">
                    How the next bid grows as the price rises. The first bid of a
                    lot is the player&apos;s base price; after that the operator
                    taps a team logo and the bid rises by the tier&apos;s increment.
                    The last tier has no upper limit.
                  </p>
                </div>
                {(formData.rules.bid_increment_tiers || []).map((tier, i, arr) => {
                  const isLast = i === arr.length - 1;
                  const updateTier = (patch) => {
                    const next = arr.map((t, j) => (j === i ? { ...t, ...patch } : t));
                    setFormData({
                      ...formData,
                      rules: { ...formData.rules, bid_increment_tiers: next },
                    });
                  };
                  return (
                    <div key={i} className="flex flex-wrap items-end gap-2">
                      <div className="space-y-1">
                        <Label className="text-xs text-white/60">Bid below ₹</Label>
                        <Input
                          type="number"
                          min={1}
                          placeholder={isLast ? 'No limit' : 'e.g. 50000'}
                          disabled={isLast}
                          value={isLast ? '' : tier.up_to ?? ''}
                          onChange={(e) => updateTier({ up_to: e.target.value })}
                          className="w-36 border-white/20 bg-white/5 text-white"
                        />
                      </div>
                      <div className="space-y-1">
                        <Label className="text-xs text-white/60">Increment ₹</Label>
                        <Input
                          type="number"
                          min={1}
                          value={tier.increment ?? ''}
                          onChange={(e) => updateTier({ increment: e.target.value })}
                          className="w-36 border-white/20 bg-white/5 text-white"
                        />
                      </div>
                      <span className="pb-2 text-xs text-white/45">
                        {isLast
                          ? 'above — always applies'
                          : `then ₹${Number(tier.increment || 0).toLocaleString()} more per bid`}
                      </span>
                      {!isLast && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="mb-1 text-white/50 hover:bg-white/10 hover:text-white"
                          onClick={() => {
                            const next = arr.filter((_, j) => j !== i);
                            setFormData({
                              ...formData,
                              rules: { ...formData.rules, bid_increment_tiers: next },
                            });
                          }}
                          title="Remove this tier"
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      )}
                    </div>
                  );
                })}
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="border-white/20 bg-white/5 text-white hover:bg-white/10"
                    onClick={() => {
                      const tiers = formData.rules.bid_increment_tiers || [];
                      // Insert before the open-ended last tier.
                      const last = tiers[tiers.length - 1] || { up_to: null, increment: 20000 };
                      const prevUpTo = tiers.length > 1 ? tiers[tiers.length - 2]?.up_to : null;
                      const next = [
                        ...tiers.slice(0, -1),
                        {
                          up_to: prevUpTo ? prevUpTo + 50000 : 50000,
                          increment: 5000,
                        },
                        last,
                      ];
                      setFormData({
                        ...formData,
                        rules: { ...formData.rules, bid_increment_tiers: next },
                      });
                    }}
                  >
                    <Plus className="mr-1.5 h-4 w-4" />
                    Add tier
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="border-white/20 bg-white/5 text-white hover:bg-white/10"
                    onClick={() =>
                      setFormData({
                        ...formData,
                        rules: {
                          ...formData.rules,
                          bid_increment_tiers: DEFAULT_BID_INCREMENT_TIERS.map((t) => ({ ...t })),
                        },
                      })
                    }
                  >
                    Reset to default (+5k / +10k / +20k)
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Registration limit */}
          <Card className="glass border-white/15" data-testid="registration-limit-settings">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-white">
                <Users className="h-5 w-5 text-red-300" />
                Registration limit
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex items-center justify-between gap-4 rounded-xl border border-white/10 bg-white/5 px-4 py-3">
                <div>
                  <Label htmlFor="has-registration-limit" className="text-white/90">
                    Limit number of registrations
                  </Label>
                  <p className="text-xs text-white/50">
                    Registration closes automatically when the limit is reached
                  </p>
                </div>
                <Switch
                  id="has-registration-limit"
                  checked={formData.has_registration_limit}
                  onCheckedChange={(checked) =>
                    setFormData({
                      ...formData,
                      has_registration_limit: checked,
                      registration_limit: checked ? formData.registration_limit : null,
                    })
                  }
                />
              </div>
              {formData.has_registration_limit && (
                <div className="space-y-2">
                  <Label htmlFor="registration-limit" className="text-white/80">
                    Maximum registrations
                  </Label>
                  <Input
                    id="registration-limit"
                    type="number"
                    min={1}
                    placeholder="e.g. 100"
                    value={formData.registration_limit ?? ''}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        registration_limit: e.target.value
                          ? parseInt(e.target.value, 10)
                          : null,
                      })
                    }
                    className="border-white/20 bg-white/5 text-white"
                  />
                </div>
              )}
            </CardContent>
          </Card>

          {/* Player serial numbers */}
          <Card className="glass border-white/15" data-testid="serial-number-settings">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-white">
                <Hash className="h-5 w-5 text-red-300" />
                Player serial numbers
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="serial-starting-number" className="text-white/80">
                  Starting serial number
                </Label>
                <Input
                  id="serial-starting-number"
                  type="number"
                  min={1}
                  placeholder="1"
                  value={formData.serial_starting_number ?? ''}
                  onChange={(e) =>
                    setFormData({
                      ...formData,
                      serial_starting_number: e.target.value
                        ? parseInt(e.target.value, 10)
                        : 1,
                    })
                  }
                  className="border-white/20 bg-white/5 text-white"
                />
                <p className="text-xs text-white/50">
                  The first number given when a player is approved (default 1).
                  Players are numbered in approval order — 001, 002, 003…
                  Changing this only affects players approved afterwards.
                </p>
              </div>
            </CardContent>
          </Card>

          {/* Player card (issue #92) */}
          <Card className="glass border-white/15" data-testid="player-card-settings">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-white">
                <CreditCard className="h-5 w-5 text-red-300" />
                Player card
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <p className="text-xs text-white/50">
                Choose which fields show on the player card. The same
                card — and the same settings — appear on the LED wall /
                display board and in the player-card PDF export.
              </p>
              <div className="space-y-2">
                <Label className="text-white/90">Template</Label>
                <div className="grid gap-2 sm:grid-cols-2">
                  {PLAYER_CARD_TEMPLATES.map((template) => {
                    const selected =
                      normalizePlayerCardConfig(formData.player_card_config)
                        .template === template.id;
                    return (
                      <button
                        key={template.id}
                        type="button"
                        onClick={() =>
                          setFormData({
                            ...formData,
                            player_card_config: normalizePlayerCardConfig({
                              ...formData.player_card_config,
                              template: template.id,
                            }),
                          })
                        }
                        className={`rounded-xl border px-4 py-2.5 text-left ${
                          selected
                            ? 'border-red-300/70 bg-white/10'
                            : 'border-white/10 bg-white/5 hover:bg-white/10'
                        }`}
                      >
                        <span className="block text-sm font-semibold text-white">
                          {template.name}
                        </span>
                        <span className="block text-[11px] text-white/50">
                          {template.tagline}
                        </span>
                      </button>
                    );
                  })}
                </div>
                <p className="text-xs text-white/50">
                  The PDF export always uses the Classic layout — the
                  Stadium design is a 16:9 screen card with a photo
                  background and does not translate to the printed card.
                </p>
              </div>
              {normalizePlayerCardConfig(formData.player_card_config)
                .template === 'stadium' && (
                <div className="space-y-2">
                  <Label className="text-white/90">Stadium colour</Label>
                  <div className="flex flex-wrap gap-2">
                    {STADIUM_CARD_THEMES.map((theme) => {
                      const selected =
                        normalizePlayerCardConfig(formData.player_card_config)
                          .stadiumTheme === theme.id;
                      return (
                        <button
                          key={theme.id}
                          type="button"
                          title={theme.name}
                          aria-label={`${theme.name} theme`}
                          onClick={() =>
                            setFormData({
                              ...formData,
                              player_card_config: normalizePlayerCardConfig({
                                ...formData.player_card_config,
                                stadiumTheme: theme.id,
                              }),
                            })
                          }
                          className={`h-8 w-8 rounded-full border-2 ${
                            selected
                              ? 'border-white ring-2 ring-white/60'
                              : 'border-white/25 hover:border-white/60'
                          }`}
                          style={{
                            background: `linear-gradient(135deg, ${theme.preview[0]} 50%, ${theme.accent} 50%)`,
                          }}
                        />
                      );
                    })}
                  </div>
                </div>
              )}
              <div className="grid gap-2 sm:grid-cols-2">
                {PLAYER_CARD_CONFIG_FIELDS.map((field) => (
                  <div
                    key={field.key}
                    className="flex items-center justify-between gap-4 rounded-xl border border-white/10 bg-white/5 px-4 py-2.5"
                  >
                    <div>
                      <Label htmlFor={`player-card-${field.key}`} className="text-white/90">
                        {field.label}
                      </Label>
                      <p className="text-[11px] text-white/40">{field.group}</p>
                    </div>
                    <Switch
                      id={`player-card-${field.key}`}
                      checked={!!formData.player_card_config?.[field.key]}
                      onCheckedChange={(checked) =>
                        setFormData({
                          ...formData,
                          player_card_config: normalizePlayerCardConfig({
                            ...formData.player_card_config,
                            [field.key]: checked,
                          }),
                        })
                      }
                    />
                  </div>
                ))}
              </div>
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs text-white/50">
                  Preview — sample player from the card template.
                </p>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="border-white/20 bg-white/5 text-white hover:bg-white/10"
                  onClick={() =>
                    setFormData({
                      ...formData,
                      player_card_config: normalizePlayerCardConfig({
                        ...formData.player_card_config,
                        ...Object.fromEntries(
                          PLAYER_CARD_CONFIG_FIELDS.map((f) => [f.key, true])
                        ),
                      }),
                    })
                  }
                >
                  Show all fields
                </Button>
              </div>
              <div className="mx-auto max-w-xl">
                <PlayerCard
                  player={
                    normalizePlayerCardConfig(formData.player_card_config)
                      .template === 'stadium'
                      ? SAMPLE_STADIUM_PLAYER
                      : SAMPLE_CARD_PLAYER
                  }
                  leagueName={formData.name || 'FASHION PREMIER LEAGUE'}
                  categoryName={SAMPLE_CARD_PLAYER.category_name}
                  currentBid={SAMPLE_CARD_CURRENT_BID}
                  config={formData.player_card_config}
                  photoSrc={null}
                />
              </div>
            </CardContent>
          </Card>

          {/* Payment */}
          <Card className="glass border-white/15">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-white">
                <DollarSign className="h-5 w-5 text-red-300" />
                Registration payment
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex items-center justify-between gap-4 rounded-xl border border-white/10 bg-white/5 px-4 py-3">
                <div>
                  <Label htmlFor="collect-payment" className="text-white/90">
                    Collect payment on registration
                  </Label>
                  <p className="text-xs text-white/50">
                    Players pay the fee during public registration
                  </p>
                </div>
                <Switch
                  id="collect-payment"
                  checked={!!formData.payment_settings.collect_payment}
                  onCheckedChange={(checked) =>
                    setFormData({
                      ...formData,
                      payment_settings: {
                        ...formData.payment_settings,
                        collect_payment: checked,
                      },
                    })
                  }
                />
              </div>
              {formData.payment_settings.collect_payment && (
                <div className="space-y-2">
                  <Label htmlFor="registration-fee" className="text-white/80">
                    Registration fee amount
                  </Label>
                  <Input
                    id="registration-fee"
                    type="number"
                    min={1}
                    placeholder="e.g. 500"
                    value={formData.payment_settings.registration_fee ?? ''}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        payment_settings: {
                          ...formData.payment_settings,
                          registration_fee: e.target.value
                            ? parseInt(e.target.value, 10)
                            : null,
                        },
                      })
                    }
                    className="border-white/20 bg-white/5 text-white"
                  />
                </div>
              )}
            </CardContent>
          </Card>

          {/* Vouchers */}
          <Card className="glass border-white/15" data-testid="voucher-settings">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-white">
                <TicketPercent className="h-5 w-5 text-red-300" />
                Vouchers
              </CardTitle>
              <p className="text-sm text-white/55">
                Discount codes for this event only. Players enter a code on the public
                registration form; the discount is applied by the server.
              </p>
              {!formData.payment_settings.collect_payment && (
                <p className="text-sm text-amber-200/80">
                  Vouchers only apply when payment collection is on — turn on
                  “Collect payment on registration” above for codes to take effect.
                </p>
              )}
            </CardHeader>
            <CardContent className="space-y-4">
              {vouchersUnavailable ? (
                <p className="text-sm text-white/60">
                  Voucher management is not available yet — the server does not serve
                  voucher endpoints for this event.
                </p>
              ) : (
                <>
                  {/* Create a voucher */}
                  <div
                    className="space-y-3 rounded-xl border border-dashed border-white/15 p-4"
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        createVoucher();
                      }
                    }}
                  >
                    <p className="text-sm font-medium text-white">Create a voucher code</p>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div className="space-y-1.5">
                        <Label className="text-white/70">Type</Label>
                        <Select
                          value={voucherDraft.type}
                          onValueChange={(value) =>
                            setVoucherDraft({ ...voucherDraft, type: value, value: '' })
                          }
                        >
                          <SelectTrigger className="border-white/20 bg-white/5 text-white">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="full">Full free — no payment</SelectItem>
                            <SelectItem value="percent">% off</SelectItem>
                            <SelectItem value="fixed">₹ off</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                      {voucherDraft.type !== 'full' && (
                        <div className="space-y-1.5">
                          <Label className="text-white/70">
                            {voucherDraft.type === 'percent' ? 'Percent off (1–99)' : 'Rupees off'}
                          </Label>
                          <Input
                            type="number"
                            min={1}
                            max={voucherDraft.type === 'percent' ? 99 : undefined}
                            placeholder={voucherDraft.type === 'percent' ? 'e.g. 50' : 'e.g. 100'}
                            value={voucherDraft.value}
                            onChange={(e) =>
                              setVoucherDraft({ ...voucherDraft, value: e.target.value })
                            }
                            className="border-white/20 bg-white/5 text-white placeholder:text-white/35"
                          />
                        </div>
                      )}
                      <div className="space-y-1.5">
                        <Label className="text-white/70">Max uses (blank = unlimited)</Label>
                        <Input
                          type="number"
                          min={1}
                          placeholder="e.g. 20"
                          value={voucherDraft.max_uses}
                          onChange={(e) =>
                            setVoucherDraft({ ...voucherDraft, max_uses: e.target.value })
                          }
                          className="border-white/20 bg-white/5 text-white placeholder:text-white/35"
                        />
                      </div>
                      <div className="space-y-1.5">
                        <Label className="text-white/70">Expiry (blank = none)</Label>
                        <Input
                          type="date"
                          value={voucherDraft.expires_at}
                          onChange={(e) =>
                            setVoucherDraft({ ...voucherDraft, expires_at: e.target.value })
                          }
                          className="border-white/20 bg-white/5 text-white"
                        />
                      </div>
                      <div className="space-y-1.5">
                        <Label className="text-white/70">
                          Custom code (blank = auto-generated)
                        </Label>
                        <Input
                          value={voucherDraft.code}
                          onChange={(e) =>
                            setVoucherDraft({
                              ...voucherDraft,
                              code: e.target.value.toUpperCase(),
                            })
                          }
                          placeholder="e.g. EARLYBIRD"
                          className="border-white/20 bg-white/5 text-white placeholder:text-white/35"
                        />
                      </div>
                      <div className="space-y-1.5">
                        <Label className="text-white/70">Label (optional)</Label>
                        <Input
                          value={voucherDraft.label}
                          onChange={(e) =>
                            setVoucherDraft({ ...voucherDraft, label: e.target.value })
                          }
                          placeholder="e.g. VIP invitees"
                          className="border-white/20 bg-white/5 text-white placeholder:text-white/35"
                        />
                      </div>
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      className="border-white/20 bg-white/5 text-white hover:bg-white/10"
                      onClick={createVoucher}
                      disabled={creatingVoucher}
                    >
                      <Plus className="mr-1.5 h-4 w-4" />
                      {creatingVoucher ? 'Creating…' : 'Create voucher'}
                    </Button>
                  </div>

                  {/* Existing codes */}
                  {vouchersLoading ? (
                    <p className="text-sm text-white/60">Loading vouchers…</p>
                  ) : vouchers.length === 0 ? (
                    <p className="text-sm text-white/60">No voucher codes yet.</p>
                  ) : (
                    <div className="space-y-2">
                      {vouchers.map((v) => {
                        const used = v.used_count || 0;
                        const isEditing = editingVoucherId === v.id;
                        const busy = voucherBusyId === v.id;
                        return (
                          <div
                            key={v.id || v.code}
                            className="space-y-3 rounded-xl border border-white/10 bg-white/5 px-3 py-3"
                          >
                            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                              <div className="min-w-0 flex-1">
                                <p className="flex flex-wrap items-center gap-2 font-medium text-white">
                                  <span className="font-mono">{v.code}</span>
                                  <span className="rounded-full bg-white/10 px-2 py-0.5 text-xs text-white/80">
                                    {describeVoucher(v)}
                                  </span>
                                  {v.label && (
                                    <span className="text-xs font-normal text-white/50">
                                      {v.label}
                                    </span>
                                  )}
                                </p>
                                <p className="text-xs text-white/45">
                                  Used {used}
                                  {v.max_uses ? ` / ${v.max_uses}` : ' / unlimited'}
                                  {v.expires_at
                                    ? ` · expires ${new Date(v.expires_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}`
                                    : ' · no expiry'}
                                  {!v.active && ' · inactive'}
                                </p>
                              </div>
                              <div className="flex flex-wrap items-center gap-3">
                                <label className="flex items-center gap-2 text-xs text-white/70">
                                  <Switch
                                    checked={!!v.active}
                                    disabled={busy}
                                    onCheckedChange={() => toggleVoucherActive(v)}
                                  />
                                  Active
                                </label>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="ghost"
                                  className="text-white/70 hover:text-white"
                                  disabled={busy}
                                  onClick={() => copyText('Voucher code', v.code)}
                                  aria-label={`Copy code ${v.code}`}
                                >
                                  <Copy className="h-4 w-4" />
                                </Button>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="ghost"
                                  className="text-white/70 hover:text-white"
                                  disabled={busy}
                                  onClick={() =>
                                    isEditing ? setEditingVoucherId(null) : startVoucherEdit(v)
                                  }
                                >
                                  {isEditing ? 'Cancel' : 'Edit'}
                                </Button>
                                {used === 0 ? (
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="ghost"
                                    className="text-white/50 hover:text-red-300"
                                    disabled={busy}
                                    onClick={() => deleteVoucher(v)}
                                    aria-label={`Delete voucher ${v.code}`}
                                  >
                                    <Trash2 className="h-4 w-4" />
                                  </Button>
                                ) : (
                                  <span
                                    className="text-xs text-white/40"
                                    title="Used codes cannot be deleted — deactivate them instead"
                                  >
                                    Used — deactivate to stop it
                                  </span>
                                )}
                              </div>
                            </div>
                            {isEditing && (
                              <div className="grid gap-3 border-t border-white/10 pt-3 sm:grid-cols-3">
                                <div className="space-y-1.5">
                                  <Label className="text-white/70">
                                    Max uses (blank = unlimited)
                                  </Label>
                                  <Input
                                    type="number"
                                    min={1}
                                    value={editDraft.max_uses}
                                    onChange={(e) =>
                                      setEditDraft({ ...editDraft, max_uses: e.target.value })
                                    }
                                    className="border-white/20 bg-white/5 text-white"
                                  />
                                </div>
                                <div className="space-y-1.5">
                                  <Label className="text-white/70">Expiry (blank = none)</Label>
                                  <Input
                                    type="date"
                                    value={editDraft.expires_at}
                                    onChange={(e) =>
                                      setEditDraft({ ...editDraft, expires_at: e.target.value })
                                    }
                                    className="border-white/20 bg-white/5 text-white"
                                  />
                                </div>
                                <div className="space-y-1.5">
                                  <Label className="text-white/70">Label</Label>
                                  <Input
                                    value={editDraft.label}
                                    onChange={(e) =>
                                      setEditDraft({ ...editDraft, label: e.target.value })
                                    }
                                    className="border-white/20 bg-white/5 text-white"
                                  />
                                </div>
                                <div className="sm:col-span-3">
                                  <Button
                                    type="button"
                                    size="sm"
                                    className="bg-red-600 text-white hover:bg-red-700"
                                    disabled={busy}
                                    onClick={() => saveVoucherEdit(v)}
                                  >
                                    {busy ? 'Saving…' : 'Save changes'}
                                  </Button>
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </>
              )}
            </CardContent>
          </Card>

          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Link to={`/admin/auction/${eventId}`}>
              <Button
                type="button"
                variant="outline"
                className="w-full border-white/20 bg-white/5 text-white hover:bg-white/10 sm:w-auto"
              >
                Live control
              </Button>
            </Link>
            <Button
              type="submit"
              disabled={saving}
              className="bg-red-600 text-white hover:bg-red-700"
              data-testid="save-event-settings"
            >
              {saving ? 'Saving…' : 'Save settings'}
            </Button>
          </div>
        </form>
      </div>
    </AppShell>
  );
};

export default EventSettings;
