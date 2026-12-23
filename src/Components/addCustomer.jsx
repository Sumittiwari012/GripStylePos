import React, { useState } from 'react';
import './payment.css'; // same window style as Payment

const API_BASE_URL = 'https://gripstyleapi.runasp.net';

// onCustomerAdded lets the parent (BillingSection) know a customer was created
function AddCustomer({ onClose, onCustomerAdded }) {
  const [customerInfo, setCustomerInfo] = useState({
    name: 'WALK-IN', // Set default to WALK-IN
    phone: ''
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const handleChange = (e) => {
    const { name, value } = e.target;
    setCustomerInfo({ ...customerInfo, [name]: value });
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError('');

    try {
      const response = await fetch(`${API_BASE_URL}/addCustomer`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          Name: customerInfo.name,
          PhoneNumber: customerInfo.phone
        })
      });

      if (!response.ok) {
        throw new Error(`Request failed with status ${response.status}`);
      }

      const savedCustomer = await response.json();

      if (onCustomerAdded) {
        onCustomerAdded(savedCustomer);
      }

      onClose();
    } catch (err) {
      console.error('Failed to save customer:', err);
      setError('Could not save customer. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="pm pm-overlay">
      <div className="pm-window pm-window--small">
        <button type="button" className="pm-close" aria-label="Close" onClick={onClose}>&times;</button>

        <h2 className="pm-title">Add new customer</h2>

        <form onSubmit={handleSave} className="pm-form">
          <label className="pm-label">
            Customer name
            <input
              type="text"
              name="name"
              placeholder="e.g. John Doe"
              value={customerInfo.name}
              onChange={handleChange}
              className="pm-input"
              required
            />
          </label>

          <label className="pm-label">
            Phone number
            <input
              type="tel"
              name="phone"
              placeholder="e.g. +91 9876543210"
              value={customerInfo.phone}
              onChange={handleChange}
              className="pm-input"
              required
            />
          </label>

          {error && <p className="pm-error">{error}</p>}

          <button type="submit" className="pm-primary" disabled={saving}>
            {saving ? 'Saving...' : 'Save customer'}
          </button>
        </form>
      </div>
    </div>
  );
}

export default AddCustomer;