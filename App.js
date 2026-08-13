/**
 * Portage — single-file app: Customer · Driver · Store · Admin
 * XAMPP + MySQL backend
 */
const { useState, useEffect, useMemo, useCallback } = React;

const API_BASE = (() => {
  const path = window.location.pathname.replace(/\/[^/]*$/, '/');
  return window.location.origin + path + 'api/index.php?r=';
})();

const CATEGORIES = [
  { id: 'food', label: 'Food', desc: 'Restaurants & takeout', emoji: '🍜' },
  { id: 'groceries', label: 'Groceries', desc: 'Markets & stores', emoji: '🛒' },
  { id: 'pharmacy', label: 'Pharmacy', desc: 'Rx & health', emoji: '💊' },
  { id: 'package', label: 'Package', desc: 'Boxes & parcels', emoji: '📦' },
  { id: 'documents', label: 'Documents', desc: 'Papers & IDs', emoji: '📄' },
  { id: 'anything', label: 'Anything', desc: 'Free-form request', emoji: '✨' },
];
const SPEEDS = [
  { id: 'standard', label: 'Standard', blurb: 'Best value' },
  { id: 'express', label: 'Express', blurb: 'Faster' },
  { id: 'priority', label: 'Priority', blurb: 'Fastest' },
];
const SIZES = ['small', 'medium', 'large', 'xl'];
const FLOW = ['accepted', 'heading_pickup', 'arrived_pickup', 'collected', 'heading_dropoff', 'arrived_dropoff', 'delivered'];

function getToken() { return localStorage.getItem('portage_token'); }
function setToken(t) { t ? localStorage.setItem('portage_token', t) : localStorage.removeItem('portage_token'); }

async function api(route, opts = {}) {
  const headers = { 'Content-Type': 'application/json', ...(opts.headers || {}) };
  const t = getToken();
  let url = API_BASE + route;
  if (t && opts.auth !== false) {
    headers.Authorization = 'Bearer ' + t;
    headers['X-Auth-Token'] = t; // XAMPP/Apache often strips Authorization
  }
  let res;
  try {
    res = await fetch(url, { ...opts, headers });
  } catch {
    throw new Error('Cannot reach API. Is XAMPP Apache + MySQL running?');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || res.statusText || 'Request failed');
  return data;
}

function money(n) {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(n || 0);
}

function localFee(category, size, speed, distanceKm, promoCode) {
  const base = { food: 3.99, groceries: 4.49, pharmacy: 5.99, package: 4.99, documents: 3.49, anything: 5.49 }[category] || 5.49;
  const sizeFee = { small: 0, medium: 1.5, large: 3.25, xl: 5.5 }[size] || 0;
  const rate = { standard: 0, express: 0.25, priority: 0.5 }[speed] || 0;
  const distanceFee = Math.round(Math.max(0.5, distanceKm) * 0.95 * 100) / 100;
  const speedSurcharge = Math.round((base + sizeFee) * rate * 100) / 100;
  const serviceFee = 1.49;
  let subtotal = Math.round((base + sizeFee + distanceFee + speedSurcharge + serviceFee) * 100) / 100;
  if (subtotal < 4.99) subtotal = 4.99;
  let promoDiscount = 0;
  const code = (promoCode || '').toUpperCase();
  if (code === 'PORTAGE10') promoDiscount = Math.round(subtotal * 0.1 * 100) / 100;
  if (code === 'WELCOME5') promoDiscount = Math.min(5, subtotal);
  if (code === 'FAST20') promoDiscount = Math.round(subtotal * 0.2 * 100) / 100;
  const total = Math.round(Math.max(0, subtotal - promoDiscount) * 100) / 100;
  const etaMin = Math.round(distanceKm * (speed === 'priority' ? 2.8 : speed === 'express' ? 3.5 : 4.2) + (speed === 'priority' ? 6 : speed === 'express' ? 8 : 12));
  return { baseFee: base, sizeFee, distanceFee, speedSurcharge, serviceFee, promoDiscount, total, etaMin, distanceKm };
}

function statusPill(status) {
  const s = String(status || '');
  if (s === 'available') return 'pill-amber';
  if (s === 'delivered') return 'pill-live';
  if (s === 'cancelled') return 'pill-red';
  return 'pill-ink';
}

function Btn({ children, variant = 'primary', className = '', ...props }) {
  return <button className={`btn btn-${variant} ${className}`} {...props}>{children}</button>;
}

function Header({ title, subtitle, onBack, right }) {
  return (
    <header className="header">
      {onBack && <button className="btn btn-ghost" style={{ padding: 6 }} onClick={onBack}>←</button>}
      <div className="grow">
        <h1>{title}</h1>
        {subtitle && <div className="muted">{subtitle}</div>}
      </div>
      {right}
    </header>
  );
}

function Brand() {
  return (
    <div className="row" style={{ gap: 12 }}>
      <div className="brand-mark"><span className="dot-g" /><span className="line-a" /><span className="dot-r" /></div>
      <div>
        <div className="font-d" style={{ fontSize: '1.45rem', fontWeight: 700 }}>Portage</div>
        <div className="muted">Carry anything, anywhere</div>
      </div>
    </div>
  );
}

/* ===================== LOGIN ===================== */
function Login({ onAuthed }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [role, setRole] = useState('customer');
  const [mode, setMode] = useState('login');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [apiOk, setApiOk] = useState(null);

  useEffect(() => {
    api('health', { auth: false }).then(() => setApiOk(true)).catch(() => setApiOk(false));
  }, []);

  async function submit(e) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      if (mode === 'signup') {
        const res = await api('auth/signup', {
          method: 'POST', auth: false,
          body: JSON.stringify({ name, email, password, role, storeName: name, address: 'San Francisco, CA' }),
        });
        setToken(res.accessToken);
        onAuthed(res.user);
      } else {
        const res = await api('auth/login', {
          method: 'POST', auth: false,
          body: JSON.stringify({ email, password }),
        });
        setToken(res.accessToken);
        onAuthed(res.user);
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  const demos = [
    { email: 'alex@portage.app', label: 'Customer', role: 'customer', emoji: '📦', desc: 'Send & track anything', color: 'linear-gradient(135deg,#1B2A4A,#243556)' },
    { email: 'marcus@portage.app', label: 'Driver', role: 'courier', emoji: '🛵', desc: 'Go online · accept jobs', color: 'linear-gradient(135deg,#E8963C,#d4842e)' },
    { email: 'store@portage.app', label: 'Store', role: 'store', emoji: '🏪', desc: 'Dispatch delivery jobs', color: 'linear-gradient(135deg,#3F7D58,#2f5f43)' },
    { email: 'admin@portage.app', label: 'Admin', role: 'admin', emoji: '🛡️', desc: 'Platform control center', color: 'linear-gradient(135deg,#0F1A2E,#1B2A4A)' },
  ];

  const [step, setStep] = useState('pick'); // pick | form
  const selected = demos.find((d) => d.email === email);

  function pickRole(d) {
    setEmail(d.email);
    setPassword('demo123');
    setRole(d.role === 'courier' ? 'courier' : d.role);
    setMode('login');
    setError('');
    setStep('form');
  }

  return (
    <div className="shell pad" style={{ paddingTop: 36 }}>
      <Brand />

      {step === 'pick' && mode === 'login' && (
        <>
          <h2 className="font-d" style={{ margin: '1.1rem 0 4px', fontSize: '1.55rem' }}>Choose your dashboard</h2>
          <p className="muted mb">Then sign in with email & password</p>
          <div className="mb">
            {apiOk === true && <span className="pill pill-live">● MySQL live</span>}
            {apiOk === false && <span className="pill pill-amber">○ Start Apache + MySQL in XAMPP</span>}
          </div>
          <div className="stack">
            {demos.map((d) => (
              <button
                key={d.email}
                type="button"
                className="role-card"
                style={{ background: d.color }}
                onClick={() => pickRole(d)}
              >
                <div className="icon">{d.emoji}</div>
                <div className="grow" style={{ textAlign: 'left' }}>
                  <div style={{ fontWeight: 700, fontSize: 16 }}>{d.label}</div>
                  <div style={{ opacity: 0.85, fontSize: 12 }}>{d.desc}</div>
                </div>
                <span style={{ opacity: 0.9 }}>→</span>
              </button>
            ))}
          </div>
          <p className="center muted mt">
            New here? <a href="#" onClick={(e) => { e.preventDefault(); setMode('signup'); setStep('form'); setEmail(''); setPassword(''); setError(''); }}>Create account</a>
          </p>
        </>
      )}

      {(step === 'form' || mode === 'signup') && (
        <>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            style={{ marginBottom: 8, paddingLeft: 0 }}
            onClick={() => { setStep('pick'); setMode('login'); setError(''); }}
          >
            ← Back to roles
          </button>
          <h2 className="font-d" style={{ margin: '0 0 4px', fontSize: '1.55rem' }}>
            {mode === 'signup' ? 'Create account' : `Sign in · ${selected?.label || 'Account'}`}
          </h2>
          <p className="muted mb">
            {mode === 'signup'
              ? 'Choose a role and create your login'
              : selected
                ? `${selected.emoji} ${selected.desc}`
                : 'Enter your email and password'}
          </p>
          <div className="mb">
            {apiOk === true && <span className="pill pill-live">● MySQL live</span>}
            {apiOk === false && <span className="pill pill-amber">○ Start Apache + MySQL</span>}
          </div>

          <form className="stack" onSubmit={submit}>
            {mode === 'signup' && (
              <>
                <input className="input" placeholder="Full name / store name" value={name} onChange={(e) => setName(e.target.value)} required />
                <div className="grid2">
                  {['customer', 'courier', 'store'].map((r) => (
                    <button type="button" key={r} className={`select-row ${role === r ? 'active' : ''}`} onClick={() => setRole(r)}>
                      <span style={{ textTransform: 'capitalize', fontWeight: 600, fontSize: 13 }}>{r === 'courier' ? 'Driver' : r}</span>
                    </button>
                  ))}
                </div>
              </>
            )}
            <label className="muted" style={{ fontSize: 11, textTransform: 'uppercase' }}>Email</label>
            <input className="input" type="email" placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="username" />
            <label className="muted" style={{ fontSize: 11, textTransform: 'uppercase' }}>Password</label>
            <input className="input" type="password" placeholder="Password" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={6} autoComplete="current-password" />
            {mode === 'login' && selected && (
              <div className="muted" style={{ fontSize: 12 }}>Demo password: <strong>demo123</strong></div>
            )}
            {error && <div className="error">{error}</div>}
            <Btn type="submit" className="btn-lg" disabled={loading}>
              {loading ? 'Signing in…' : mode === 'login' ? 'Sign in' : 'Create account'}
            </Btn>
          </form>

          <p className="center muted mt">
            {mode === 'login'
              ? <>New here? <a href="#" onClick={(e) => { e.preventDefault(); setMode('signup'); setEmail(''); setPassword(''); setError(''); }}>Sign up</a></>
              : <>Have an account? <a href="#" onClick={(e) => { e.preventDefault(); setMode('login'); setStep('pick'); setError(''); }}>Sign in</a></>}
          </p>
        </>
      )}
    </div>
  );
}

/* ===================== CUSTOMER ===================== */
function CustomerHome({ user, onPick, onHistory, onLogout, activeOrder, onTrack }) {
  return (
    <div className="shell">
      <div className="pad" style={{ paddingTop: 22 }}>
        <div className="row space mb">
          <div>
            <div className="muted">Customer · {user.name.split(' ')[0]}</div>
            <h1 className="font-d" style={{ margin: 0, fontSize: '1.65rem', lineHeight: 1.15 }}>
              What should we<br /><span style={{ color: 'var(--amber)' }}>carry?</span>
            </h1>
          </div>
          <div className="row">
            <Btn variant="secondary" className="btn-sm" onClick={onHistory}>History</Btn>
            <Btn variant="ghost" className="btn-sm" onClick={onLogout}>Out</Btn>
          </div>
        </div>
        {activeOrder && activeOrder.status !== 'delivered' && (
          <button className="ink-banner row space mb" onClick={onTrack} style={{ width: '100%', border: 0, cursor: 'pointer' }}>
            <div>
              <div style={{ fontWeight: 600, textTransform: 'capitalize' }}>{String(activeOrder.status).replace(/_/g, ' ')}</div>
              <div style={{ opacity: .65, fontSize: 12 }} className="truncate">
                {(activeOrder.pickup?.address || '').split(',')[0]} → {(activeOrder.dropoff?.address || '').split(',')[0]}
              </div>
            </div>
            <span style={{ color: 'var(--amber)' }}>→</span>
          </button>
        )}
        <div className="grid2">
          {CATEGORIES.map((c) => (
            <button key={c.id} className="tile" onClick={() => onPick(c.id)}>
              <div style={{ fontSize: 24 }}>{c.emoji}</div>
              <div className="font-d" style={{ fontWeight: 700, marginTop: 8 }}>{c.label}</div>
              <div className="muted" style={{ fontSize: 11 }}>{c.desc}</div>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

function RequestFlow({ category, onBack, onOrdered }) {
  const [step, setStep] = useState(0);
  const [size, setSize] = useState('small');
  const [item, setItem] = useState('');
  const [items, setItems] = useState([]);
  const [notes, setNotes] = useState('');
  const [pickup, setPickup] = useState('214 Valencia St, San Francisco, CA 94103');
  const [dropoff, setDropoff] = useState('1 Market St, San Francisco, CA 94105');
  const [speed, setSpeed] = useState('standard');
  const [promo, setPromo] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const dist = 1.5 + ((pickup.length * 7 + dropoff.length * 13) % 40) / 10;
  const fee = useMemo(() => localFee(category, size, speed, dist, promo), [category, size, speed, dist, promo]);
  const cat = CATEGORIES.find((c) => c.id === category);

  async function confirm() {
    setError(''); setLoading(true);
    try {
      const res = await api('orders', {
        method: 'POST',
        body: JSON.stringify({
          category, size, speed, promoCode: promo,
          items: items.length ? items : [{ name: notes || cat.label, quantity: 1 }],
          description: notes,
          pickup: { address: pickup }, dropoff: { address: dropoff },
        }),
      });
      onOrdered(res.order);
    } catch (e) { setError(e.message); }
    finally { setLoading(false); }
  }

  if (step === 0) {
    return (
      <div className="shell">
        <Header title="Build request" subtitle={cat?.label} onBack={onBack} />
        <div className="pad stack">
          <div className="muted" style={{ fontSize: 11, textTransform: 'uppercase' }}>Size</div>
          <div className="grid2">
            {SIZES.map((s) => (
              <button key={s} className={`select-row ${size === s ? 'active' : ''}`} onClick={() => setSize(s)}>
                <span style={{ textTransform: 'capitalize', fontWeight: 600 }}>{s}</span>
              </button>
            ))}
          </div>
          <div className="row">
            <input className="input grow" placeholder="Add item…" value={item} onChange={(e) => setItem(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); if (item.trim()) { setItems((x) => [...x, { name: item.trim(), quantity: 1 }]); setItem(''); } } }} />
            <Btn className="btn-md" onClick={() => { if (item.trim()) { setItems((x) => [...x, { name: item.trim(), quantity: 1 }]); setItem(''); } }}>Add</Btn>
          </div>
          {items.map((it, i) => <div key={i} className="card row space"><span>{it.name}</span><span className="font-m muted">×{it.quantity}</span></div>)}
          <textarea className="input" placeholder="Notes…" value={notes} onChange={(e) => setNotes(e.target.value)} />
        </div>
        <div className="footer-bar"><Btn className="btn-lg" onClick={() => setStep(1)}>Continue</Btn></div>
      </div>
    );
  }
  if (step === 1) {
    return (
      <div className="shell">
        <Header title="Locations & speed" onBack={() => setStep(0)} />
        <div className="pad stack">
          <div className="map center" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--slate)', fontSize: 12 }}>
            {dist.toFixed(1)} km · ~{fee.etaMin} min
          </div>
          <label className="muted" style={{ fontSize: 11 }}>PICKUP</label>
          <input className="input" value={pickup} onChange={(e) => setPickup(e.target.value)} />
          <label className="muted" style={{ fontSize: 11 }}>DROP-OFF</label>
          <input className="input" value={dropoff} onChange={(e) => setDropoff(e.target.value)} />
          {SPEEDS.map((s) => {
            const f = localFee(category, size, s.id, dist, promo);
            return (
              <button key={s.id} className={`select-row ${speed === s.id ? 'active' : ''}`} onClick={() => setSpeed(s.id)}>
                <span><div style={{ fontWeight: 700 }}>{s.label}</div><div className="muted" style={{ fontSize: 11 }}>~{f.etaMin} min</div></span>
                <span className="font-m" style={{ fontWeight: 700, color: speed === s.id ? 'var(--amber)' : 'inherit' }}>{money(f.total)}</span>
              </button>
            );
          })}
        </div>
        <div className="footer-bar"><Btn className="btn-lg" onClick={() => setStep(2)}>Review · {money(fee.total)}</Btn></div>
      </div>
    );
  }
  return (
    <div className="shell">
      <Header title="Review & pay" onBack={() => setStep(1)} />
      <div className="pad stack">
        <div className="card row"><span style={{ fontSize: 28 }}>{cat?.emoji}</span>
          <div><div className="font-d" style={{ fontWeight: 700, textTransform: 'capitalize' }}>{category}</div>
          <div className="muted" style={{ fontSize: 12, textTransform: 'capitalize' }}>{size} · {speed}</div></div>
        </div>
        <div className="card stack">
          <div className="row"><span style={{ color: 'var(--green)', fontWeight: 600, width: 64 }}>Pickup</span><span className="grow">{pickup}</span></div>
          <div className="route" />
          <div className="row"><span style={{ color: 'var(--red)', fontWeight: 600, width: 64 }}>Drop-off</span><span className="grow">{dropoff}</span></div>
        </div>
        <input className="input" placeholder="Promo (PORTAGE10)" value={promo} onChange={(e) => setPromo(e.target.value.toUpperCase())} />
        <div className="card stack" style={{ fontSize: 14 }}>
          <div className="row space"><span className="muted">Base</span><span className="font-m">{money(fee.baseFee)}</span></div>
          <div className="row space"><span className="muted">Distance</span><span className="font-m">+{money(fee.distanceFee)}</span></div>
          {fee.speedSurcharge > 0 && <div className="row space"><span className="muted">Speed</span><span className="font-m" style={{ color: 'var(--amber)' }}>+{money(fee.speedSurcharge)}</span></div>}
          {fee.promoDiscount > 0 && <div className="row space"><span className="muted">Promo</span><span className="font-m success">−{money(fee.promoDiscount)}</span></div>}
          <div className="route" />
          <div className="row space"><span style={{ fontWeight: 700 }}>Total</span><span className="font-d" style={{ fontSize: '1.4rem', fontWeight: 700 }}>{money(fee.total)}</span></div>
        </div>
        {error && <div className="error">{error}</div>}
      </div>
      <div className="footer-bar">
        <Btn variant="amber" className="btn-lg" disabled={loading} onClick={confirm}>
          {loading ? 'Placing…' : `Pay ${money(fee.total)} & dispatch`}
        </Btn>
      </div>
    </div>
  );
}

function Matching({ order, onDone }) {
  const [pct, setPct] = useState(12);
  const [found, setFound] = useState(false);
  useEffect(() => {
    const a = setTimeout(() => setPct(50), 500);
    const b = setTimeout(() => setPct(85), 1400);
    const c = setTimeout(() => { setFound(true); setPct(100); }, 2200);
    const d = setTimeout(onDone, 3000);
    return () => [a, b, c, d].forEach(clearTimeout);
  }, [onDone]);
  return (
    <div className="shell pad center" style={{ paddingTop: 80 }}>
      <div className="radar">{!found && <><span /><span /></>}<div className="core">{found ? '✓' : '📦'}</div></div>
      <h2 className="font-d">{found ? 'Out for drivers' : 'Dispatching…'}</h2>
      <p className="muted">{found ? 'Drivers nearby can accept your job' : 'Publishing to the driver network'}</p>
      <div className="progress mt" style={{ maxWidth: 260, margin: '20px auto 0' }}><i style={{ width: pct + '%' }} /></div>
      <p className="muted mt" style={{ fontSize: 12 }}>Open the <strong>Driver</strong> account to accept this job</p>
    </div>
  );
}

function Tracking({ order, onComplete }) {
  const [status, setStatus] = useState(order.status === 'available' ? 'available' : order.status || 'accepted');
  async function advance() {
    if (status === 'available') return;
    const idx = FLOW.indexOf(status);
    const next = FLOW[Math.min(idx + 1, FLOW.length - 1)];
    setStatus(next);
    try { await api(`orders/${order.id}/status`, { method: 'POST', body: JSON.stringify({ status: next }) }); } catch {}
    if (next === 'delivered') onComplete({ ...order, status: next });
  }
  return (
    <div className="shell">
      <Header title="Live tracking" subtitle={`ETA ~${order.etaMin || 20} min`} />
      <div className="map" style={{ margin: 16 }} />
      <div className="pad stack">
        <div className="card row space">
          <div>
            <div style={{ fontWeight: 700 }}>{order.courierName || (status === 'available' ? 'Waiting for driver' : 'Courier')}</div>
            <div className="muted" style={{ fontSize: 12 }}>{money(order.total)}</div>
          </div>
          <span className={`pill ${statusPill(status)}`}>{String(status).replace(/_/g, ' ')}</span>
        </div>
        {status !== 'available' && (
          <div className="card">
            {FLOW.map((s, i) => (
              <div key={s} className="row" style={{ padding: '5px 0', opacity: i <= FLOW.indexOf(status) ? 1 : .35 }}>
                <span style={{ width: 10, height: 10, borderRadius: 99, background: i <= FLOW.indexOf(status) ? 'var(--amber)' : 'rgba(27,42,74,.15)' }} />
                <span style={{ fontSize: 13, textTransform: 'capitalize', fontWeight: i === FLOW.indexOf(status) ? 700 : 500 }}>{s.replace(/_/g, ' ')}</span>
              </div>
            ))}
          </div>
        )}
        {status === 'available' && <div className="card muted">Job is live on the driver board. Log in as marcus@portage.app to accept it.</div>}
        {status !== 'delivered' && status !== 'available' && (
          <Btn className="btn-lg" variant="amber" onClick={advance}>{status === 'arrived_dropoff' ? 'Confirm delivery' : 'Advance status (demo)'}</Btn>
        )}
      </div>
    </div>
  );
}

function Delivered({ order, onDone }) {
  const [rating, setRating] = useState(5);
  const [tip, setTip] = useState(0);
  async function finish() {
    try { await api(`orders/${order.id}/rate`, { method: 'POST', body: JSON.stringify({ rating, tip }) }); } catch {}
    onDone();
  }
  return (
    <div className="shell pad center" style={{ paddingTop: 56 }}>
      <div style={{ fontSize: 48 }}>✓</div>
      <h2 className="font-d">Delivered</h2>
      <div className="mt mb">{[1,2,3,4,5].map((n) => <span key={n} className="star" onClick={() => setRating(n)}>{n <= rating ? '★' : '☆'}</span>)}</div>
      <div className="row" style={{ justifyContent: 'center', gap: 8, marginBottom: 20 }}>
        {[0, 2, 3, 5].map((t) => (
          <button key={t} className={`btn ${tip === t ? 'btn-amber' : 'btn-secondary'} btn-sm`} onClick={() => setTip(t)}>{t === 0 ? 'No tip' : money(t)}</button>
        ))}
      </div>
      <Btn className="btn-lg" onClick={finish}>Done</Btn>
    </div>
  );
}

function History({ onBack }) {
  const [orders, setOrders] = useState([]);
  useEffect(() => { api('orders').then((r) => setOrders(r.orders || [])).catch(() => {}); }, []);
  return (
    <div className="shell">
      <Header title="History" onBack={onBack} />
      <div className="pad stack">
        {!orders.length && <p className="muted center">No orders yet</p>}
        {orders.map((o) => (
          <div key={o.id} className="card row space">
            <div className="grow">
              <div style={{ fontWeight: 700, textTransform: 'capitalize' }}>{o.category}</div>
              <div className="muted truncate" style={{ fontSize: 12 }}>{o.dropoff?.address}</div>
            </div>
            <div>
              <div className="font-m" style={{ fontWeight: 600, textAlign: 'right' }}>{money(o.total)}</div>
              <span className={`pill ${statusPill(o.status)}`}>{o.status}</span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/* ===================== DRIVER ===================== */
function DriverDashboard({ user, onLogout }) {
  const [courier, setCourier] = useState(null);
  const [available, setAvailable] = useState([]);
  const [active, setActive] = useState(null);
  const [tab, setTab] = useState('jobs');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [wallet, setWallet] = useState(null);
  const [txns, setTxns] = useState([]);
  const [payouts, setPayouts] = useState([]);
  const [payoutAmt, setPayoutAmt] = useState('');
  const [payoutMethod, setPayoutMethod] = useState('bank');
  const [payoutDetails, setPayoutDetails] = useState('');
  const [payoutMsg, setPayoutMsg] = useState('');

  const refresh = useCallback(async () => {
    try {
      const me = await api('courier/me');
      setCourier(me.courier);
      const jobs = await api('courier/jobs');
      setAvailable(jobs.available || []);
      setActive(jobs.active || null);
      try {
        const w = await api('courier/wallet');
        setWallet(w.wallet);
        const tr = await api('courier/wallet/transactions');
        setTxns(tr.transactions || []);
        const po = await api('courier/wallet/payouts');
        setPayouts(po.payouts || []);
      } catch (_) { /* wallet optional until migrated */ }
    } catch (e) { setErr(e.message); }
  }, []);

  useEffect(() => { refresh(); const t = setInterval(refresh, 4000); return () => clearInterval(t); }, [refresh]);

  async function toggleOnline() {
    setBusy(true);
    try {
      if (courier?.status === 'online' || courier?.status === 'busy') await api('courier/offline', { method: 'POST' });
      else await api('courier/online', { method: 'POST' });
      await refresh();
    } catch (e) { setErr(e.message); }
    finally { setBusy(false); }
  }

  async function accept(id) {
    setBusy(true);
    try {
      const res = await api(`courier/jobs/${id}/accept`, { method: 'POST' });
      setActive(res.order);
      setTab('active');
      await refresh();
    } catch (e) { setErr(e.message); }
    finally { setBusy(false); }
  }

  async function advance() {
    if (!active) return;
    const idx = FLOW.indexOf(active.status);
    const next = FLOW[Math.min(idx + 1, FLOW.length - 1)];
    setBusy(true);
    try {
      await api(`orders/${active.id}/status`, { method: 'POST', body: JSON.stringify({ status: next }) });
      await refresh();
      if (next === 'delivered') setTab('jobs');
    } catch (e) { setErr(e.message); }
    finally { setBusy(false); }
  }

  const isOnline = courier && courier.status !== 'offline';

  return (
    <div className="shell">
      <Header
        title="Driver"
        subtitle={user.name}
        right={<Btn variant="ghost" className="btn-sm" onClick={onLogout}>Out</Btn>}
      />
      <div className="pad stack">
        <button
          className="online-toggle"
          style={{ background: isOnline ? 'linear-gradient(180deg,#f0a54f,var(--amber))' : 'linear-gradient(180deg,#243556,var(--ink))' }}
          onClick={toggleOnline}
          disabled={busy || courier?.status === 'busy'}
        >
          {courier?.status === 'busy' ? '● On delivery' : isOnline ? '● Online — tap to go offline' : '○ Offline — tap to go online'}
        </button>

        <div className="grid3">
          <div className="stat"><div className="val">{money(wallet?.balance ?? courier?.wallet_balance)}</div><div className="lbl">Wallet</div></div>
          <div className="stat"><div className="val">{money(courier?.earnings_today)}</div><div className="lbl">Today</div></div>
          <div className="stat"><div className="val">{courier?.completed_today ?? 0}</div><div className="lbl">Trips</div></div>
        </div>

        <div className="tabs" style={{ padding: 0 }}>
          <button className={`tab ${tab === 'jobs' ? 'active' : ''}`} onClick={() => setTab('jobs')}>Jobs ({available.length})</button>
          <button className={`tab ${tab === 'active' ? 'active' : ''}`} onClick={() => setTab('active')}>Active</button>
          <button className={`tab ${tab === 'wallet' ? 'active' : ''}`} onClick={() => setTab('wallet')}>Wallet</button>
        </div>

        {err && <div className="error">{err}</div>}

        {tab === 'jobs' && (
          <div className="stack">
            {!isOnline && <div className="card muted">Go online to accept jobs from customers & stores.</div>}
            {isOnline && !available.length && <div className="card muted center">No open jobs — waiting for dispatch…</div>}
            {available.map((j) => (
              <div key={j.id} className="card job-card stack">
                <div className="row space">
                  <div>
                    <div style={{ fontWeight: 700, textTransform: 'capitalize' }}>{j.category} · {j.speed}</div>
                    <div className="muted" style={{ fontSize: 12 }}>{j.storeName ? `Store: ${j.storeName}` : j.source}</div>
                  </div>
                  <div className="font-d" style={{ fontWeight: 700, color: 'var(--amber)' }}>{money(j.payout)}</div>
                </div>
                <div className="muted" style={{ fontSize: 12 }}>
                  <div>📍 {(j.pickup?.address || '').split(',').slice(0, 2).join(',')}</div>
                  <div>🏁 {(j.dropoff?.address || '').split(',').slice(0, 2).join(',')}</div>
                </div>
                <div className="row space">
                  <span className="muted font-m" style={{ fontSize: 12 }}>{j.distanceKm} km · ~{j.etaMin} min</span>
                  <Btn variant="amber" className="btn-sm" disabled={!isOnline || busy} onClick={() => accept(j.id)}>Accept</Btn>
                </div>
              </div>
            ))}
          </div>
        )}

        {tab === 'active' && (
          <div className="stack">
            {!active && <div className="card muted center">No active delivery</div>}
            {active && (
              <>
                <div className="ink-banner">
                  <div className="row space">
                    <div style={{ fontWeight: 700, textTransform: 'capitalize' }}>{active.status.replace(/_/g, ' ')}</div>
                    <span>{money(active.payout)}</span>
                  </div>
                  <div style={{ opacity: .7, fontSize: 12, marginTop: 6 }}>{active.customerName || 'Customer'}</div>
                </div>
                <div className="card stack">
                  <div><span className="muted">Pickup</span><div>{active.pickup?.address}</div></div>
                  <div className="route" />
                  <div><span className="muted">Drop-off</span><div>{active.dropoff?.address}</div></div>
                </div>
                <div className="card">
                  {FLOW.map((s, i) => (
                    <div key={s} className="row" style={{ padding: '4px 0', opacity: i <= FLOW.indexOf(active.status) ? 1 : .3 }}>
                      <span style={{ width: 8, height: 8, borderRadius: 99, background: i <= FLOW.indexOf(active.status) ? 'var(--amber)' : '#ccc' }} />
                      <span style={{ fontSize: 13, textTransform: 'capitalize' }}>{s.replace(/_/g, ' ')}</span>
                    </div>
                  ))}
                </div>
                {active.status !== 'delivered' && (
                  <Btn variant="amber" className="btn-lg" disabled={busy} onClick={advance}>
                    {active.status === 'arrived_dropoff' ? 'Complete delivery' : 'Next step'}
                  </Btn>
                )}
              </>
            )}
          </div>
        )}

        {tab === 'wallet' && (
          <div className="stack">
            <div className="ink-banner">
              <div className="muted" style={{ color: 'rgba(246,241,231,.7)', fontSize: 12 }}>Available balance</div>
              <div className="font-d" style={{ fontSize: '2rem', fontWeight: 700 }}>{money(wallet?.available ?? wallet?.balance)}</div>
              <div className="row space" style={{ marginTop: 12, fontSize: 12, opacity: 0.85 }}>
                <span>Lifetime {money(wallet?.lifetime)}</span>
                <span>Pending payout {money(wallet?.pendingPayout)}</span>
              </div>
            </div>

            <div className="card stack">
              <div style={{ fontWeight: 700 }}>Request payout</div>
              <div className="muted" style={{ fontSize: 12 }}>Min $5 · funds held until admin marks paid</div>
              <input className="input" type="number" min="5" step="0.01" placeholder="Amount" value={payoutAmt} onChange={(e) => setPayoutAmt(e.target.value)} />
              <div className="grid2">
                {['bank', 'mobile_money', 'paypal'].map((m) => (
                  <button type="button" key={m} className={`select-row ${payoutMethod === m ? 'active' : ''}`} onClick={() => setPayoutMethod(m)}>
                    <span style={{ fontWeight: 600, fontSize: 12, textTransform: 'capitalize' }}>{m.replace('_', ' ')}</span>
                  </button>
                ))}
              </div>
              <input className="input" placeholder="Account / phone / email" value={payoutDetails} onChange={(e) => setPayoutDetails(e.target.value)} />
              {payoutMsg && <div className={payoutMsg.startsWith('Error') ? 'error' : 'muted'}>{payoutMsg}</div>}
              <Btn
                variant="amber"
                className="btn-lg"
                disabled={busy}
                onClick={async () => {
                  setBusy(true); setPayoutMsg('');
                  try {
                    await api('courier/wallet/payout', {
                      method: 'POST',
                      body: JSON.stringify({ amount: Number(payoutAmt), method: payoutMethod, accountDetails: payoutDetails }),
                    });
                    setPayoutMsg('Payout requested. Admin will process it.');
                    setPayoutAmt(''); setPayoutDetails('');
                    await refresh();
                  } catch (e) { setPayoutMsg('Error: ' + e.message); }
                  finally { setBusy(false); }
                }}
              >
                Request payout
              </Btn>
            </div>

            <div style={{ fontWeight: 700 }}>Transactions</div>
            {txns.length === 0 && <div className="card muted">No transactions yet. Complete a delivery to earn.</div>}
            {txns.map((tx) => (
              <div key={tx.id} className="card row space">
                <div className="grow">
                  <div style={{ fontWeight: 600, textTransform: 'capitalize' }}>{tx.type}</div>
                  <div className="muted" style={{ fontSize: 11 }}>{tx.description || '—'}</div>
                </div>
                <div style={{ textAlign: 'right' }}>
                  <div className="font-m" style={{ fontWeight: 700, color: tx.amount >= 0 ? 'var(--green)' : 'var(--red)' }}>
                    {tx.amount >= 0 ? '+' : ''}{money(tx.amount)}
                  </div>
                  <div className="muted font-m" style={{ fontSize: 10 }}>bal {money(tx.balanceAfter)}</div>
                </div>
              </div>
            ))}

            {payouts.length > 0 && (
              <>
                <div style={{ fontWeight: 700, marginTop: 8 }}>Payout requests</div>
                {payouts.map((p) => (
                  <div key={p.id} className="card row space">
                    <div>
                      <div style={{ fontWeight: 600 }}>{money(p.amount)}</div>
                      <div className="muted" style={{ fontSize: 11 }}>{p.method} · {p.account_details}</div>
                    </div>
                    <span className={`pill ${p.status === 'paid' ? 'pill-live' : p.status === 'rejected' ? 'pill-amber' : 'pill-ink'}`}>{p.status}</span>
                  </div>
                ))}
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

/* ===================== STORE ===================== */
function StoreDashboard({ user, onLogout }) {
  const [store, setStore] = useState(null);
  const [stats, setStats] = useState(null);
  const [orders, setOrders] = useState([]);
  const [tab, setTab] = useState('board');
  const [err, setErr] = useState('');
  // new job form
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [pickup, setPickup] = useState('');
  const [dropoff, setDropoff] = useState('');
  const [item, setItem] = useState('');
  const [speed, setSpeed] = useState('standard');
  const [notes, setNotes] = useState('');
  const [loading, setLoading] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const s = await api('store/me');
      setStore(s.store);
      if (s.store?.address) {
        setPickup((prev) => prev || s.store.address);
      }
      const st = await api('store/stats');
      setStats(st);
      const o = await api('orders');
      setOrders(o.orders || []);
    } catch (e) { setErr(e.message); }
  }, []);

  useEffect(() => { refresh(); const t = setInterval(refresh, 5000); return () => clearInterval(t); }, [refresh]);

  async function createJob(e) {
    e.preventDefault();
    if (!pickup.trim() || !dropoff.trim() || !customerName.trim()) return;
    setLoading(true); setErr('');
    try {
      await api('orders', {
        method: 'POST',
        body: JSON.stringify({
          source: 'store',
          category: store?.category || 'food',
          size: 'medium',
          speed,
          customerName,
          customerPhone,
          pickupAddress: pickup.trim(),
          dropoffAddress: dropoff.trim(),
          items: [{ name: item || 'Order', quantity: 1 }],
          description: notes,
        }),
      });
      setCustomerName(''); setCustomerPhone(''); setDropoff(''); setItem(''); setNotes('');
      setPickup(store?.address || '');
      setTab('board');
      await refresh();
    } catch (ex) { setErr(ex.message); }
    finally { setLoading(false); }
  }

  return (
    <div className="shell">
      <Header
        title={store?.name || 'Store'}
        subtitle="Dispatch jobs to drivers"
        right={<Btn variant="ghost" className="btn-sm" onClick={onLogout}>Out</Btn>}
      />
      <div className="pad stack">
        <div className="grid2">
          <div className="stat"><div className="val">{stats?.pending ?? 0}</div><div className="lbl">Awaiting driver</div></div>
          <div className="stat"><div className="val">{stats?.active ?? 0}</div><div className="lbl">In transit</div></div>
          <div className="stat"><div className="val">{stats?.delivered ?? 0}</div><div className="lbl">Delivered</div></div>
          <div className="stat"><div className="val">{money(stats?.revenue)}</div><div className="lbl">Revenue</div></div>
        </div>

        <div className="tabs" style={{ padding: 0 }}>
          <button className={`tab ${tab === 'board' ? 'active' : ''}`} onClick={() => setTab('board')}>Job board</button>
          <button className={`tab ${tab === 'new' ? 'active' : ''}`} onClick={() => setTab('new')}>+ New delivery</button>
        </div>

        {err && <div className="error">{err}</div>}

        {tab === 'new' && (
          <form className="stack" onSubmit={createJob}>
            <label className="muted" style={{ fontSize: 11, textTransform: 'uppercase' }}>Pickup address *</label>
            <input
              className="input"
              placeholder="Where should the driver collect from?"
              value={pickup}
              onChange={(e) => setPickup(e.target.value)}
              required
            />
            {store?.address && pickup !== store.address && (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                style={{ alignSelf: 'flex-start', paddingLeft: 0 }}
                onClick={() => setPickup(store.address)}
              >
                Use store address: {store.address}
              </button>
            )}
            <label className="muted" style={{ fontSize: 11, textTransform: 'uppercase' }}>Drop-off address *</label>
            <input className="input" placeholder="Customer delivery address *" value={dropoff} onChange={(e) => setDropoff(e.target.value)} required />
            <label className="muted" style={{ fontSize: 11, textTransform: 'uppercase' }}>Customer</label>
            <input className="input" placeholder="Customer name *" value={customerName} onChange={(e) => setCustomerName(e.target.value)} required />
            <input className="input" placeholder="Customer phone" value={customerPhone} onChange={(e) => setCustomerPhone(e.target.value)} />
            <input className="input" placeholder="Order items" value={item} onChange={(e) => setItem(e.target.value)} />
            <textarea className="input" placeholder="Driver notes" value={notes} onChange={(e) => setNotes(e.target.value)} />
            <div className="stack">
              {SPEEDS.map((s) => (
                <button type="button" key={s.id} className={`select-row ${speed === s.id ? 'active' : ''}`} onClick={() => setSpeed(s.id)}>
                  <span style={{ fontWeight: 600 }}>{s.label}</span>
                  <span className="muted" style={{ fontSize: 12 }}>{s.blurb}</span>
                </button>
              ))}
            </div>
            <Btn type="submit" variant="amber" className="btn-lg" disabled={loading}>
              {loading ? 'Publishing…' : 'Publish job to drivers'}
            </Btn>
          </form>
        )}

        {tab === 'board' && (
          <div className="stack">
            {!orders.length && <div className="card muted center">No jobs yet — create a delivery</div>}
            {orders.map((o) => (
              <div key={o.id} className="card stack">
                <div className="row space">
                  <div>
                    <div style={{ fontWeight: 700 }}>{o.customerName || 'Customer'}</div>
                    <div className="muted" style={{ fontSize: 12 }} className="truncate">{o.dropoff?.address}</div>
                  </div>
                  <span className={`pill ${statusPill(o.status)}`}>{o.status}</span>
                </div>
                <div className="row space">
                  <span className="muted" style={{ fontSize: 12 }}>
                    {o.courierName ? `Driver: ${o.courierName}` : 'Waiting for driver'}
                  </span>
                  <span className="font-m" style={{ fontWeight: 600 }}>{money(o.total)}</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

/* ===================== ADMIN ===================== */
function AdminDashboard({ user, onLogout }) {
  const [stats, setStats] = useState(null);
  const [tab, setTab] = useState('overview');
  const [orders, setOrders] = useState([]);
  const [users, setUsers] = useState([]);
  const [couriers, setCouriers] = useState([]);
  const [stores, setStores] = useState([]);
  const [payouts, setPayouts] = useState([]);

  async function loadPayouts() {
    try {
      const r = await api('admin/payouts');
      setPayouts(r.payouts || []);
    } catch (_) {}
  }

  useEffect(() => {
    api('admin/stats').then(setStats).catch(() => {});
    api('orders').then((r) => setOrders(r.orders || [])).catch(() => {});
    api('admin/users').then((r) => setUsers(r.users || [])).catch(() => {});
    api('admin/couriers').then((r) => setCouriers(r.couriers || [])).catch(() => {});
    api('admin/stores').then((r) => setStores(r.stores || [])).catch(() => {});
    loadPayouts();
  }, []);

  return (
    <div className="shell shell-wide">
      <Header
        title="Admin"
        subtitle="Portage control center"
        right={<Btn variant="ghost" className="btn-sm" onClick={onLogout}>Out</Btn>}
      />
      <div className="tabs">
        {['overview', 'orders', 'payouts', 'users', 'drivers', 'stores'].map((t) => (
          <button key={t} className={`tab ${tab === t ? 'active' : ''}`} onClick={() => setTab(t)} style={{ textTransform: 'capitalize' }}>{t}</button>
        ))}
      </div>
      <div className="pad stack">
        {tab === 'overview' && (
          <>
            <div className="grid4">
              <div className="stat"><div className="val">{stats?.orders ?? '—'}</div><div className="lbl">Orders</div></div>
              <div className="stat"><div className="val">{stats?.availableJobs ?? '—'}</div><div className="lbl">Open jobs</div></div>
              <div className="stat"><div className="val">{stats?.activeDeliveries ?? '—'}</div><div className="lbl">In transit</div></div>
              <div className="stat"><div className="val">{money(stats?.revenue)}</div><div className="lbl">Revenue</div></div>
              <div className="stat"><div className="val">{stats?.users ?? '—'}</div><div className="lbl">Users</div></div>
              <div className="stat"><div className="val">{stats?.onlineCouriers ?? 0}/{stats?.couriers ?? 0}</div><div className="lbl">Drivers online</div></div>
              <div className="stat"><div className="val">{stats?.stores ?? '—'}</div><div className="lbl">Stores</div></div>
            </div>
            <div className="card">
              <div className="font-d" style={{ fontWeight: 700, marginBottom: 8 }}>Platform health</div>
              <div className="muted" style={{ fontSize: 13, lineHeight: 1.5 }}>
                Jobs from <strong>customers</strong> and <strong>stores</strong> enter the open pool.
                Online <strong>drivers</strong> accept and complete deliveries. This admin view monitors the full loop.
              </div>
            </div>
          </>
        )}

        {tab === 'orders' && (
          <div className="card" style={{ overflowX: 'auto' }}>
            <table className="table">
              <thead><tr><th>ID</th><th>Source</th><th>Status</th><th>Route</th><th>Total</th><th>Driver</th></tr></thead>
              <tbody>
                {orders.map((o) => (
                  <tr key={o.id}>
                    <td className="font-m">#{o.id}</td>
                    <td>{o.source}</td>
                    <td><span className={`pill ${statusPill(o.status)}`}>{o.status}</span></td>
                    <td className="truncate" style={{ maxWidth: 160 }}>{(o.dropoff?.address || '').split(',')[0]}</td>
                    <td className="font-m">{money(o.total)}</td>
                    <td>{o.courierName || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!orders.length && <p className="muted center">No orders</p>}
          </div>
        )}

        {tab === 'payouts' && (
          <div className="stack">
            {!payouts.length && <div className="card muted center">No payout requests</div>}
            {payouts.map((p) => (
              <div key={p.id} className="card stack">
                <div className="row space">
                  <div>
                    <div style={{ fontWeight: 700 }}>{p.courier_name || 'Driver'} · {money(p.amount)}</div>
                    <div className="muted" style={{ fontSize: 12 }}>{p.method} · {p.account_details}</div>
                  </div>
                  <span className={`pill ${p.status === 'paid' ? 'pill-live' : 'pill-ink'}`}>{p.status}</span>
                </div>
                {p.status === 'pending' && (
                  <div className="row" style={{ gap: 8 }}>
                    <Btn className="btn-sm" variant="secondary" onClick={async () => {
                      await api(`admin/payouts/${p.id}`, { method: 'POST', body: JSON.stringify({ action: 'approve' }) });
                      loadPayouts();
                    }}>Approve</Btn>
                    <Btn className="btn-sm" variant="amber" onClick={async () => {
                      await api(`admin/payouts/${p.id}`, { method: 'POST', body: JSON.stringify({ action: 'paid' }) });
                      loadPayouts();
                    }}>Mark paid</Btn>
                    <Btn className="btn-sm" variant="ghost" onClick={async () => {
                      await api(`admin/payouts/${p.id}`, { method: 'POST', body: JSON.stringify({ action: 'reject', note: 'Rejected by admin' }) });
                      loadPayouts();
                    }}>Reject</Btn>
                  </div>
                )}
                {p.status === 'approved' && (
                  <Btn className="btn-sm" variant="amber" onClick={async () => {
                    await api(`admin/payouts/${p.id}`, { method: 'POST', body: JSON.stringify({ action: 'paid' }) });
                    loadPayouts();
                  }}>Mark paid (debit wallet)</Btn>
                )}
              </div>
            ))}
          </div>
        )}

        {tab === 'users' && (
          <div className="stack">
            {users.map((u) => (
              <div key={u.id} className="card row space">
                <div>
                  <div style={{ fontWeight: 600 }}>{u.name}</div>
                  <div className="muted" style={{ fontSize: 12 }}>{u.email}</div>
                </div>
                <span className="pill pill-ink">{u.role}</span>
              </div>
            ))}
          </div>
        )}

        {tab === 'drivers' && (
          <div className="stack">
            {couriers.map((c) => (
              <div key={c.id} className="card row space">
                <div className="row">
                  <div style={{ width: 40, height: 40, borderRadius: 12, background: 'var(--ink)', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700, fontSize: 12 }}>{c.avatar}</div>
                  <div>
                    <div style={{ fontWeight: 600 }}>{c.name}</div>
                    <div className="muted" style={{ fontSize: 12 }}>{c.vehicle} · ★ {c.rating}</div>
                  </div>
                </div>
                <div style={{ textAlign: 'right' }}>
                  <span className={`pill ${c.status === 'online' ? 'pill-live' : c.status === 'busy' ? 'pill-amber' : 'pill-ink'}`}>{c.status}</span>
                  <div className="font-m" style={{ fontSize: 12, marginTop: 4 }}>{money(c.earnings_today)}</div>
                </div>
              </div>
            ))}
          </div>
        )}

        {tab === 'stores' && (
          <div className="stack">
            {stores.map((s) => (
              <div key={s.id} className="card row space">
                <div>
                  <div style={{ fontWeight: 600 }}>{s.name}</div>
                  <div className="muted" style={{ fontSize: 12 }}>{s.address}</div>
                </div>
                <span className={`pill ${s.is_open ? 'pill-live' : 'pill-ink'}`}>{s.is_open ? 'Open' : 'Closed'}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

/* ===================== ROOT ===================== */
function App() {
  const [user, setUser] = useState(null);
  const [booting, setBooting] = useState(true);
  const [screen, setScreen] = useState('home');
  const [category, setCategory] = useState(null);
  const [activeOrder, setActiveOrder] = useState(null);

  useEffect(() => {
    const t = getToken();
    if (!t) { setBooting(false); return; }
    api('auth/me').then((r) => setUser(r.user)).catch(() => setToken(null)).finally(() => setBooting(false));
  }, []);

  function logout() {
    setToken(null); setUser(null); setActiveOrder(null); setScreen('home');
  }

  if (booting) {
    return <div className="shell center" style={{ paddingTop: 120 }}><div className="font-d" style={{ fontSize: 28, fontWeight: 700 }}>Portage</div><div className="muted">Loading…</div></div>;
  }

  if (!user) return <Login onAuthed={setUser} />;

  if (user.role === 'courier') return <DriverDashboard user={user} onLogout={logout} />;
  if (user.role === 'store') return <StoreDashboard user={user} onLogout={logout} />;
  if (user.role === 'admin') return <AdminDashboard user={user} onLogout={logout} />;

  // Customer flow
  if (screen === 'request' && category) {
    return (
      <RequestFlow
        category={category}
        onBack={() => setScreen('home')}
        onOrdered={(order) => { setActiveOrder(order); setScreen('matching'); }}
      />
    );
  }
  if (screen === 'matching' && activeOrder) {
    return <Matching order={activeOrder} onDone={() => setScreen('tracking')} />;
  }
  if (screen === 'tracking' && activeOrder) {
    return <Tracking order={activeOrder} onComplete={(o) => { setActiveOrder(o); setScreen('delivered'); }} />;
  }
  if (screen === 'delivered' && activeOrder) {
    return <Delivered order={activeOrder} onDone={() => { setActiveOrder(null); setScreen('home'); }} />;
  }
  if (screen === 'history') return <History onBack={() => setScreen('home')} />;

  return (
    <CustomerHome
      user={user}
      activeOrder={activeOrder}
      onPick={(id) => { setCategory(id); setScreen('request'); }}
      onHistory={() => setScreen('history')}
      onLogout={logout}
      onTrack={() => setScreen('tracking')}
    />
  );
}

ReactDOM.createRoot(document.getElementById('root')).render(<App />);
