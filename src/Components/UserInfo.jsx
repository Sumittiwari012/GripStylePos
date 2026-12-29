import React, { useState, useEffect } from 'react';

const API_BASE_URL = 'https://gripstyleapi.runasp.net';

// Logged-in user's name, with details behind the "i" button
export default function UserInfo({ userId, counterId, isAdmin }) {
  const [user, setUser] = useState(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    setUser(null);
    if (!userId) return undefined;
    let ignore = false;
    fetch(`${API_BASE_URL}/api/Auth/user/${userId}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => { if (!ignore && data) setUser(data); })
      .catch((err) => console.error('User fetch error:', err));
    return () => { ignore = true; };
  }, [userId]);

  if (!user) return null;

  return (
    <div style={{ position: 'relative', marginLeft: 'auto', fontWeight: 700, fontSize: '.85rem' }}>
      👤 {user.name}{isAdmin ? ' (Admin)' : ` | Counter ${counterId}`}{' '}
      <button type="button" onClick={() => setOpen(!open)} aria-label="User details" aria-expanded={open}
        style={{ width: 24, height: 24, padding: 0, borderRadius: '50%', border: '1px solid currentColor', background: 'none', color: 'inherit', fontStyle: 'italic', cursor: 'pointer' }}>
        i
      </button>
      {open && (
        <div style={{ position: 'absolute', right: 0, top: 'calc(100% + 6px)', zIndex: 40, whiteSpace: 'nowrap', textAlign: 'left', fontWeight: 400, lineHeight: 1.8, padding: '10px 14px', background: '#fff', color: '#000', border: '1px solid #ddd', borderRadius: 8, boxShadow: '0 4px 12px rgba(0,0,0,.2)' }}>
          <div>ID: {user.id}</div>
          <div>Role: {user.userTypeName ?? '-'}</div>
          <div>Mobile: {user.mobileNumber ?? '-'}</div>
          {!isAdmin && user.activeSession?.loginTime && (
            <div>Login: {new Date(user.activeSession.loginTime).toLocaleString('en-IN')}</div>
          )}
        </div>
      )}
    </div>
  );
}
