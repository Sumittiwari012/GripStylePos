import React, { useState, useEffect, Fragment } from 'react';

/**
 * Generic table that fetches a list and renders the given `columns`.
 *
 * Pass either:
 *   - `endpoint` (string): static URL, fetched once, no date controls shown.
 *   - `buildEndpoint` (fn): (fromDate, toDate) => url string, where fromDate/toDate
 *     are 'YYYY-MM-DD'. When provided, date-range inputs are rendered above the
 *     table (defaulting to today) and re-fetch on change.
 *
 * Optional expandable rows: pass `rowKey` (field name), `buildDetailEndpoint`
 * (fromDate, toDate) => url and `detailColumns`. Clicking the first cell of a row
 * shows the detail lines that have the same `rowKey` value.
 *
 * columns: [{ key: 'invoiceNumber', label: 'Invoice #', render?: (row) => ReactNode }]
 */

const toDateParam = (date) => {
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
};

function DataTable({ endpoint, buildEndpoint, columns, title, emptyMessage, rowKey, buildDetailEndpoint, detailColumns, phoneKey }) {
  const today = toDateParam(new Date());
  const [fromDate, setFromDate] = useState(today);
  const [toDate, setToDate] = useState(today);

  const [rows, setRows] = useState([]);
  const [digits, setDigits] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const resolvedEndpoint = buildEndpoint ? buildEndpoint(fromDate, toDate) : endpoint;

  const detailEndpoint = buildDetailEndpoint ? buildDetailEndpoint(fromDate, toDate) : '';
  const [details, setDetails] = useState({ rows: [], loading: false, error: '' });
  const [openKey, setOpenKey] = useState(null);

  // Line items load separately, so the list still shows if they fail
  useEffect(() => {
    if (!detailEndpoint) return undefined;
    let cancelled = false;
    setDetails({ rows: [], loading: true, error: '' });

    fetch(detailEndpoint)
      .then((response) => {
        if (!response.ok) throw new Error(`Request failed with status ${response.status}`);
        return response.json();
      })
      .then((data) => {
        if (!cancelled) setDetails({ rows: Array.isArray(data) ? data : [], loading: false, error: '' });
      })
      .catch((err) => {
        if (!cancelled) setDetails({ rows: [], loading: false, error: err.message });
      });

    return () => {
      cancelled = true;
    };
  }, [detailEndpoint]);

  const renderCell = (col, row) => (col.render ? col.render(row) : String(row[col.key] ?? ''));

  const renderDetail = (key) => {
    if (details.loading) return <p>Loading items...</p>;
    if (details.error) return <p style={styles.error}>Could not load items. {details.error}</p>;
    const lines = details.rows.filter((line) => line[rowKey] === key);
    if (lines.length === 0) return <p>No items found for this invoice.</p>;
    return (
      <table style={styles.table}>
        <thead>
          <tr>{detailColumns.map((col) => <th key={col.key} style={styles.th}>{col.label}</th>)}</tr>
        </thead>
        <tbody>
          {lines.map((line, i) => (
            <tr key={i}>
              {detailColumns.map((col) => <td key={col.key} style={styles.td}>{renderCell(col, line)}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    );
  };

  useEffect(() => {
    let cancelled = false;

    const fetchData = async () => {
      setLoading(true);
      setError('');
      try {
        const response = await fetch(resolvedEndpoint);
        if (!response.ok) {
          throw new Error(`Request failed with status ${response.status}`);
        }
        const data = await response.json();
        if (!cancelled) setRows(Array.isArray(data) ? data : []);
      } catch (err) {
        if (!cancelled) setError(err.message);
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    fetchData();
    return () => {
      cancelled = true;
    };
  }, [resolvedEndpoint]);

  // Search by the last 4 digits of the phone number, within the loaded rows
  const shownRows = phoneKey && digits
    ? rows.filter((row) => String(row[phoneKey] ?? '').replace(/\D/g, '').slice(-4).includes(digits))
    : rows;

  return (
    <div style={styles.wrapper}>
      {title && <h2 style={styles.title}>{title}</h2>}

      {buildEndpoint && (
        <div style={styles.filterBar}>
          <label style={styles.filterLabel}>
            From
            <input
              type="date"
              value={fromDate}
              max={toDate}
              onChange={(e) => setFromDate(e.target.value)}
              style={styles.dateInput}
            />
          </label>
          <label style={styles.filterLabel}>
            To
            <input
              type="date"
              value={toDate}
              min={fromDate}
              max={today}
              onChange={(e) => setToDate(e.target.value)}
              style={styles.dateInput}
            />
          </label>
          <button
            type="button"
            onClick={() => { setFromDate(today); setToDate(today); }}
            style={styles.todayButton}
          >
            Today
          </button>
          {phoneKey && (
            <label style={styles.filterLabel}>
              Phone (last 4 digits)
              <input
                type="search"
                inputMode="numeric"
                maxLength={4}
                placeholder="e.g. 9539"
                value={digits}
                onChange={(e) => setDigits(e.target.value.replace(/\D/g, ''))}
                style={styles.dateInput}
              />
            </label>
          )}
        </div>
      )}

      {loading && <p>Loading...</p>}
      {error && <p style={styles.error}>{error}</p>}

      {!loading && !error && (
        shownRows.length > 0 ? (
          <div style={styles.tableScroll}>
            <table style={styles.table}>
              <thead>
                <tr>
                  {columns.map((col) => (
                    <th key={col.key} style={styles.th}>{col.label}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {shownRows.map((row, i) => {
                  const key = rowKey ? row[rowKey] : undefined;
                  const isOpen = detailColumns != null && openKey === key;
                  return (
                    <Fragment key={row.id ?? key ?? i}>
                      <tr>
                        {columns.map((col, c) => (
                          <td key={col.key} style={styles.td}>
                            {detailColumns && c === 0 ? (
                              <button
                                type="button"
                                aria-expanded={isOpen}
                                onClick={() => setOpenKey(isOpen ? null : key)}
                                style={styles.expandButton}
                              >
                                {isOpen ? '▾' : '▸'} {renderCell(col, row)}
                              </button>
                            ) : renderCell(col, row)}
                          </td>
                        ))}
                      </tr>
                      {isOpen && (
                        <tr>
                          <td colSpan={columns.length} style={styles.detailCell}>{renderDetail(key)}</td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <p>
            {rows.length > 0
              ? `No match for ${digits} between these dates.`
              : emptyMessage || 'No records found.'}
          </p>
        )
      )}
    </div>
  );
}

const styles = {
  wrapper: { marginTop: '10px' },
  title: { fontSize: '1.3rem', color: '#1B2A4A', marginBottom: '16px' },
  error: { color: '#dc3545', fontSize: '0.9rem' },
  filterBar: {
    display: 'flex',
    alignItems: 'flex-end',
    gap: '16px',
    marginBottom: '16px',
    flexWrap: 'wrap'
  },
  filterLabel: {
    display: 'flex',
    flexDirection: 'column',
    fontSize: '0.8rem',
    color: '#555',
    fontWeight: 'bold',
    gap: '4px'
  },
  dateInput: {
    padding: '6px 8px',
    borderRadius: '4px',
    border: '1px solid #ccc',
    fontSize: '0.85rem'
  },
  todayButton: {
    padding: '7px 14px',
    borderRadius: '4px',
    border: '1px solid #ccc',
    backgroundColor: '#fff',
    cursor: 'pointer',
    fontSize: '0.85rem',
    fontWeight: 'bold',
    color: '#333'
  },
  tableScroll: {
    overflowX: 'auto',
    backgroundColor: '#fff',
    borderRadius: '8px',
    boxShadow: '0 2px 8px rgba(0,0,0,0.08)'
  },
  table: { width: '100%', borderCollapse: 'collapse', fontSize: '0.85rem' },
  th: {
    textAlign: 'left',
    borderBottom: '2px solid #ddd',
    padding: '10px 12px',
    color: '#555',
    whiteSpace: 'nowrap'
  },
  expandButton: {
    border: 'none',
    background: 'none',
    padding: '4px 0',
    color: 'inherit',
    font: 'inherit',
    fontWeight: 'bold',
    cursor: 'pointer'
  },
  detailCell: {
    padding: '4px 12px 12px 28px',
    borderBottom: '1px solid #f0f0f0'
  },
  td: {
    padding: '8px 12px',
    borderBottom: '1px solid #f0f0f0',
    whiteSpace: 'nowrap'
  }
};

export default DataTable;