import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
/**
 * Users page — every account with its role.
 *
 * FLOW: api.users() (GET /admin/api/users) -> `accounts` -> filtered by the role
 * buttons and the search box -> table. Opened from the sidebar in App.tsx.
 */
import { useEffect, useMemo, useState } from 'react';
import { api, formatDate } from '../api';
export function Users() {
    const [accounts, setAccounts] = useState(null);
    const [error, setError] = useState(null);
    const [query, setQuery] = useState('');
    const [filter, setFilter] = useState('all');
    // Load all accounts once when the page opens.
    useEffect(() => {
        let live = true;
        api.users().then((d) => live && setAccounts(d.users), (e) => live && setError(e.message));
        return () => { live = false; };
    }, []);
    // The rows actually displayed: accounts that match the role filter and the search text.
    const shown = useMemo(() => {
        const q = query.trim().toLowerCase();
        return (accounts ?? []).filter((a) => {
            if (filter !== 'all' && a.role !== filter)
                return false;
            return !q || [a.email, a.full_name, a.organisation].some((v) => (v ?? '').toLowerCase().includes(q));
        });
    }, [accounts, query, filter]);
    // Number shown on each filter button.
    const count = (f) => (accounts ?? []).filter((a) => f === 'all' || a.role === f).length;
    return (_jsxs("section", { className: "card", children: [_jsxs("div", { className: "toolbar", style: { marginBottom: 14, justifyContent: 'space-between' }, children: [_jsx("div", { className: "toolbar", role: "group", "aria-label": "Filter by role", children: ['all', 'user', 'admin'].map((f) => (_jsxs("button", { className: "chip", "aria-pressed": filter === f, onClick: () => setFilter(f), children: [f === 'all' ? 'All' : f === 'user' ? 'Users' : 'Admins', accounts && _jsx("span", { className: "muted num", children: count(f) })] }, f))) }), _jsx("input", { className: "input", style: { maxWidth: 280 }, placeholder: "Search name, email, organisation", "aria-label": "Search users", value: query, onChange: (e) => setQuery(e.target.value) })] }), error && _jsx("div", { className: "banner banner-error", children: error }), !accounts && !error && _jsx("div", { className: "center", children: _jsx("div", { className: "spinner" }) }), accounts && (_jsxs("div", { className: "table-wrap", children: [_jsxs("table", { children: [_jsx("thead", { children: _jsxs("tr", { children: [_jsx("th", { children: "Name" }), _jsx("th", { children: "Email" }), _jsx("th", { children: "Organisation" }), _jsx("th", { children: "Role" }), _jsx("th", { children: "Joined" })] }) }), _jsx("tbody", { children: shown.map((a) => (_jsxs("tr", { children: [_jsx("td", { style: { fontWeight: 600 }, children: a.full_name || _jsx("span", { className: "muted", children: "No name" }) }), _jsx("td", { children: a.email }), _jsx("td", { children: a.organisation || _jsx("span", { className: "muted", children: "Not set" }) }), _jsx("td", { children: a.role === 'admin' ? (_jsxs("span", { className: "pill pill-good", children: [_jsx("span", { "aria-hidden": true, children: "\u2605" }), "Admin"] })) : (_jsxs("span", { className: "pill pill-info", children: [_jsx("span", { "aria-hidden": true, children: "\u25CF" }), "User"] })) }), _jsx("td", { children: formatDate(a.created_at) })] }, a.id))) })] }), shown.length === 0 && _jsx("div", { className: "empty", children: "No users match." })] }))] }));
}
