import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import CustomerDisplaySettings from './CustomerDisplaySettings';
import { loadSettings, describeSettings } from './customerDisplay';
import { comDisplay, useComDisplay, BAUD_RATES } from './comDisplay';

// Customer display, COM port display and the UPI rule, shown inside "Display settings"
function DeviceSettings() {
  const com = useComDisplay();
  const [cfg, setCfg] = useState(() => loadSettings());
  const [editing, setEditing] = useState(false);
  const [requireCom, setRequireCom] = useState(() => localStorage.getItem('upiRequireCom') === 'true');

  const toggle = (on) => {
    setRequireCom(on);
    localStorage.setItem('upiRequireCom', String(on));
  };

  return (
    <div className="pos-devices">
      <p>Customer display: <strong>{describeSettings(cfg)}</strong></p>
      <button type="button" onClick={() => setEditing(true)}>Change customer display</button>

      <p>
        COM display:{' '}
        <strong style={{ color: com.connected ? '#15803d' : '#dc2626' }}>
          {!com.supported ? 'Not supported in this browser' : com.connected ? 'Connected' : com.connecting ? 'Connecting…' : 'Not connected'}
        </strong>
      </p>
      {com.supported && (
        <div className="pos-devices-row">
          <select
            aria-label="Baud rate"
            value={com.baudRate}
            onChange={(e) => comDisplay.setBaud(e.target.value)}
            disabled={com.connected || com.connecting}
          >
            {BAUD_RATES.map((b) => <option key={b} value={b}>{b} baud</option>)}
          </select>
          <button type="button" disabled={com.connecting} onClick={() => (com.connected ? comDisplay.disconnect() : comDisplay.connect())}>
            {com.connected ? 'Disconnect' : 'Select port & connect'}
          </button>
        </div>
      )}
      {com.supported && (
        <button type="button" disabled={!com.connected} onClick={() => comDisplay.showWelcome()}>
          Show welcome screen
        </button>
      )}
      {com.error && !com.connected && <p style={{ color: '#dc2626' }}>{com.error}</p>}

      <label>
        Require COM display for UPI
        <input type="checkbox" role="switch" checked={requireCom} onChange={(e) => toggle(e.target.checked)} />
      </label>

      {editing && createPortal(
        <CustomerDisplaySettings onClose={() => setEditing(false)} onSaved={() => setCfg(loadSettings())} />,
        document.body
      )}
    </div>
  );
}

export default DeviceSettings;