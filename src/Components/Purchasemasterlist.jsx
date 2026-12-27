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

function PurchaseMasterList() {
  const [selectedInvoice, setSelectedInvoice] = useState(null);

  // ── Counter ID from the logged-in session ──
  const counterId = localStorage.getItem('counterId');
  const today = toDateParam(new Date());

  const handlePrint = async (invoiceNumber) => {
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

      setSelectedInvoice(invoiceData);
    }
    catch (err) {
      console.error(err);
      alert(err.message);
    }
  };

  // Walk-in customers are shown by the last 4 digits of their phone number
  const customerLabel = (row) => {
    const lastFour = String(row.customerMobile ?? '').slice(-4);
    const isWalkIn = /^walk-?in$/i.test(String(row.customerName ?? '').trim());
    return isWalkIn && lastFour ? lastFour : row.customerName;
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
      key: 'discount',
      label: 'Disc',
      render: row => `₹${Number(row.discount).toFixed(0)}`
    },
    {
      key: 'isReturned',
      label: 'Ret',
      render: row => row.isReturned ? 'Y' : 'N'
    },
    {
      key: 'print',
      label: '',
      render: row => (
        <button
          onClick={() => handlePrint(row.invoiceNumber)}
          style={{
            padding: '4px 8px',
            fontSize: '11px',
            border: 'none',
            borderRadius: '4px',
            backgroundColor: '#2C6B4B',
            color: 'white',
            cursor: 'pointer'
          }}
        >
          Print
        </button>
      )
    }
  ];

  // Line items of one invoice, shown when its row is opened
  const detailColumns = [
    { key: 'productName', label: 'Product' },
    { key: 'barcode', label: 'Barcode' },
    { key: 'quantity', label: 'Qty' },
    { key: 'mrp', label: 'MRP', render: row => `₹${Number(row.mrp).toFixed(2)}` },
    { key: 'discount', label: 'Discount', render: row => `₹${Number(row.discount).toFixed(2)}` },
    {
      key: 'salePrice',
      label: 'Sale Value',
      render: row => `₹${(Number(row.salePrice) * Number(row.quantity)).toFixed(2)}`
    }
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
        buildDetailEndpoint={(fromDate, toDate) =>
          `${API_BASE_URL}/getPurchaseDetails?CounterId=${encodeURIComponent(counterId)}&FromDate=${fromDate}&ToDate=${toDate}`
        }
        detailColumns={detailColumns}
        title="Invoices"
        emptyMessage="No invoices found."
      />

      {selectedInvoice && (
        <InvoiceBill
          invoice={selectedInvoice}
          onClose={() => setSelectedInvoice(null)}
        />
      )}
    </>
  );
}

export default PurchaseMasterList;