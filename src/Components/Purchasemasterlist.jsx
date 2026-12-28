import React, { useState } from 'react';
import DataTable from './DataTable';
import InvoiceBill from './invoiceBill';

const API_BASE_URL = 'https://gripstyleapi.runasp.net';

const toDateParam = (date) => {
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
};

const actionStyle = (color) => ({
  padding: '4px 10px',
  fontSize: '11px',
  border: 'none',
  borderRadius: '4px',
  backgroundColor: color,
  color: 'white',
  cursor: 'pointer'
});

function PurchaseMasterList() {
  const [selectedInvoice, setSelectedInvoice] = useState(null);

  // ── Counter ID from the logged-in session ──
  const counterId = localStorage.getItem('counterId');
  const today = toDateParam(new Date());

  const openInvoice = async (invoiceNumber, mode) => {
    try {
      const response = await fetch(
  `${API_BASE_URL}/getTransactionDetails?invoiceNumber=${encodeURIComponent(invoiceNumber)}`
);

      if (!response.ok) {
        throw new Error("Unable to load invoice");
      }

      const data = await response.json();

      const invoiceData = {
        invoiceNumber: data.invoiceNumber,
        customer: {
          customerName: data.customerName,
          mobileNumber: data.customerMobile
        },
        cart: data.items.map(item => ({
          id: item.productId,
          name: item.productName,
          quantity: item.quantity,
          price: item.salePrice,
          mrp: item.mrp ?? item.MRP ?? 0,
          discount: item.discount ?? 0,
          cgst: item.cgst ?? 0,
          hsnCode: item.hsnCode ?? item.hsn ?? item.HSNCode ?? '-'
        })),
        totalAmount: data.totalAmount,
        discount: data.discount,
        taxAmount: data.taxAmount ?? 0,
        payableAmount: data.totalAmount - data.discount,
        payments: data.payments.map(p => ({
          method: p.paymentMethod,
          amount: p.amountPaid
        })),
        completedAt: data.purchaseDate
      };

      setSelectedInvoice({ invoice: invoiceData, mode });
    }
    catch (err) {
      console.error(err);
      alert(err.message);
    }
  };

  // Only the last 4 digits of the phone number are shown, for every customer
  const customerLabel = (row) => {
    const lastFour = String(row.customerMobile ?? '').slice(-4);
    return lastFour ? `****${lastFour}` : '—';
  };

  const columns = [
    { key: 'invoiceNumber', label: 'Invoice' },
    {
      key: 'customerName',
      label: 'Customer',
      render: row => (
        <div
          style={{
            maxWidth: '110px',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap'
          }}
        >
          {customerLabel(row)}
        </div>
      )
    },
    {
      key: 'purchaseDate',
      label: 'Date',
      render: row => new Date(row.purchaseDate).toLocaleDateString()
    },
    {
      key: 'print',
      label: '',
      render: row => (
        <div style={{ display: 'flex', gap: '8px' }}>
          <button onClick={() => openInvoice(row.invoiceNumber, 'print')} style={actionStyle('#2C6B4B')}>
            Print
          </button>
          <button onClick={() => openInvoice(row.invoiceNumber, 'send')} style={actionStyle('#128C4A')}>
            Send Bill
          </button>
        </div>
      )
    }
  ];

  // Line items of one invoice, shown when its row is opened
  const detailColumns = [
    { key: 'productName', label: 'Product' },
    { key: 'barcode', label: 'Barcode' },
    { key: 'quantity', label: 'Qty' }
  ];

  // ── Guard: don't hit the API without a CounterId, it's a required param now ──
  if (!counterId) {
    return <p style={{ color: '#dc3545' }}>Counter ID missing — please log in again.</p>;
  }

  return (
    <>
      <DataTable
        buildEndpoint={(fromDate, toDate) =>
  `${API_BASE_URL}/getPurchaseMaster?CounterId=${encodeURIComponent(counterId)}&FromDate=${fromDate}&ToDate=${toDate}`
}
        columns={columns}
        rowKey="invoiceNumber"
        phoneKey="customerMobile"
        buildDetailEndpoint={(fromDate, toDate) =>
          `${API_BASE_URL}/getPurchaseDetails?CounterId=${encodeURIComponent(counterId)}&FromDate=${fromDate}&ToDate=${toDate}`
        }
        detailColumns={detailColumns}
        title="Invoices"
        emptyMessage="No invoices found."
      />

      {selectedInvoice && (
        <InvoiceBill
          invoice={selectedInvoice.invoice}
          mode={selectedInvoice.mode}
          onClose={() => setSelectedInvoice(null)}
        />
      )}
    </>
  );
}

export default PurchaseMasterList;