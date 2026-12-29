import React, { useState } from 'react';
import './login.css';

const API_BASE_URL = 'https://gripstyleapi.runasp.net';

function LoginPage({ onLoginSuccess }) {
  const [userId, setUserId] = useState('');
  const [counterId, setCounterId] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const response = await fetch(`${API_BASE_URL}/api/Auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: Number(userId),
          counterId: counterId === '' ? 0 : Number(counterId), // admin: no counter
          password
        })
      });

      const data = await response.json();

      if (!response.ok) {
        setError(data.message || 'Login failed.');
        return;
      }

      onLoginSuccess(data.isAdmin, counterId, userId);
    } catch (err) {
      console.error('Login error:', err);
      setError('Could not reach the server. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="lg">
      <form onSubmit={handleSubmit} className="lg-card">
        <div className="lg-brand">KyzenPos</div>
        <p className="lg-sub">Sign in to start billing</p>

        <label>
          User ID
          <input type="number" value={userId} onChange={(e) => setUserId(e.target.value)} autoFocus required />
        </label>
        <label>
          Counter ID
          <input type="number" value={counterId} onChange={(e) => setCounterId(e.target.value)} placeholder="Leave blank for admin" />
        </label>
        <label>
          Password
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required />
        </label>

        {error && <p className="lg-error" role="alert">{error}</p>}

        <button type="submit" disabled={loading}>
          {loading ? 'Logging in...' : 'Login'}
        </button>
      </form>
    </div>
  );
}

export default LoginPage;