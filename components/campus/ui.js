'use client';
import { useEffect, useId, useRef } from 'react';
import { Button as RadixButton, IconButton as RadixIconButton, Badge as RadixBadge, Dialog, TextField, TextArea, SegmentedControl, Callout } from '@radix-ui/themes';
import { X, AlertCircle, Search, Monitor, Laptop, Network, Printer, Server, ArrowRight, Check, Layers, Package } from 'lucide-react';

export const deviceIcons = { Computadora: Monitor, Laptop, Impresora: Printer, Servidor: Server, Switch: Network, Router: Network, Firewall: Network, Cableado: Network };
export const normalized = value => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
export const areaName = (db, id) => db.areas.find(a => a.id === id)?.name || 'Sin área';
export const fmt = (value, time = false) => value ? new Intl.DateTimeFormat('es-MX', { day: 'numeric', month: 'short', ...(time ? { hour: '2-digit', minute: '2-digit' } : { year: 'numeric' }) }).format(new Date(value.length === 10 ? `${value}T12:00:00` : value)) : 'Sin programar';
export function Button({ children, icon: Icon, variant = 'primary', className = '', ...props }) {
  return <RadixButton size="3" variant={{ primary:'solid', secondary:'surface', ghost:'ghost', soft:'soft', danger:'soft' }[variant] || 'solid'} color={variant === 'danger' ? 'red' : undefined} className={`action-button ${className}`} {...props}>{Icon && <Icon size={17} />}{children}</RadixButton>;
}
export function IconButton({ label, children, ...props }) { return <RadixIconButton title={label} size="3" variant="ghost" color="gray" aria-label={label} {...props}>{children}</RadixIconButton>; }
export function Badge({ value }) {
  const color = ['Cerrado','En uso','Disponible','Activo'].includes(value) ? 'green' : ['Urgente','Alta','Crítica','Reabierto','Fuera de servicio'].includes(value) ? 'red' : ['En espera','Pendiente de validación','Pendiente de evaluación','Pendiente de calificación','En reparación'].includes(value) ? 'amber' : ['Asignado','En atención'].includes(value) ? 'blue' : 'gray';
  return <RadixBadge color={color} variant="soft" radius="full" size="2" className="status-badge"><span />{value}</RadixBadge>;
}
export function Modal({ title, subtitle, children, onClose, wide = false, className = '', busy = false }) {
  return <Dialog.Root open onOpenChange={open => { if (!open && !busy) onClose(); }}><Dialog.Content maxWidth={wide ? '920px' : '570px'} className={`app-dialog ${className}`} onInteractOutside={e => e.preventDefault()} aria-describedby={subtitle ? undefined : undefined}>
    <header className="dialog-heading"><div><Dialog.Title as="h2">{title}</Dialog.Title><Dialog.Description className={subtitle ? 'dialog-description' : 'sr-only'}>{subtitle || title}</Dialog.Description></div><IconButton label="Cerrar ventana" onClick={onClose} disabled={busy}><X size={22}/></IconButton></header><div className="dialog-body">{children}</div>
  </Dialog.Content></Dialog.Root>;
}
export function Field({ label, type = 'text', value, onChange, options, required, hint, className = '', ...props }) {
  const id = useId();
  return <div className={`form-field ${className}`}><label htmlFor={id}>{label}{required && <span className="required-mark"> *</span>}</label>{options ? <select id={id} value={value ?? ''} onChange={e => onChange(e.target.value)} required={required} {...props}>{options.map(o => <option key={typeof o === 'string' ? o : o.value} value={typeof o === 'string' ? o : o.value}>{typeof o === 'string' ? o : o.label}</option>)}</select> : type === 'textarea' ? <TextArea id={id} size="3" value={value ?? ''} onChange={e => onChange(e.target.value)} required={required} rows={4} {...props}/> : <TextField.Root id={id} size="3" type={type} value={value ?? ''} onChange={e => onChange(e.target.value)} required={required} {...props}/>}{hint && <small>{hint}</small>}</div>;
}
// Errors scroll into view, so a rejected form inside a long dialog never fails silently.
export function ErrorMessage({ error }) {
  const ref = useRef(null);
  useEffect(() => { if (error) ref.current?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' }); }, [error]);
  return error ? <Callout.Root ref={ref} role="alert" color="red" className="message-box"><Callout.Icon><AlertCircle size={18}/></Callout.Icon><Callout.Text>{error}</Callout.Text></Callout.Root> : null;
}
export function SearchBox({ value, onChange, placeholder = 'Buscar…', label = 'Buscar en los registros' }) { return <TextField.Root size="3" value={value} onChange={e => onChange(e.target.value)} placeholder={placeholder} aria-label={label} className="search-input"><TextField.Slot><Search size={18}/></TextField.Slot></TextField.Root>; }
export function ViewSwitch({ value, onChange, options, label }) { return <SegmentedControl.Root aria-label={label} value={value} onValueChange={v => {if(v)onChange(v);}}>{options.map(({value:key,label:text,icon:Icon})=><SegmentedControl.Item key={key} value={key}><span className="segment-label">{Icon&&<Icon size={15}/>}<span>{text}</span></span></SegmentedControl.Item>)}</SegmentedControl.Root>; }
export function Empty({ icon:Icon=Package, title, text, children, compact=false }) { return <div className={`empty-state ${compact?'compact':''}`}><div className="empty-art" aria-hidden="true"><span/><span/><div><Icon size={30} strokeWidth={1.5}/></div></div><h3>{title}</h3><p>{text}</p>{children}</div>; }
export function DeviceArt({ type='Computadora', small=false }) { const Icon = deviceIcons[type] || Monitor; return <div className={`device-art ${small?'small':''}`} aria-hidden="true"><div className="device-grid"/><span className="device-orbit"/><span className="device-object"><Icon size={small?45:74} strokeWidth={1.15}/></span><span className="device-tag"><Check size={11}/>TI</span></div>; }
export function EquipmentScene() { return <div className="equipment-scene" aria-hidden="true"><div className="scene-grid"/><div className="scene-monitor"><div><Monitor size={85} strokeWidth={1}/><span><Check size={13}/> Todo en su lugar</span></div></div><div className="scene-printer"><Printer size={38} strokeWidth={1.3}/></div><div className="scene-network"><Network size={32} strokeWidth={1.3}/></div><span className="scene-dot d1"/><span className="scene-dot d2"/><div className="scene-label"><Layers size={14}/> Un solo espacio</div></div>; }
export function EventList({ events }) { return events.length ? <ol className="timeline">{events.map(e=><li key={e.id}><span className="timeline-dot"/><div><div className="timeline-title"><strong>{e.label}</strong><time>{fmt(e.createdAt,true)}</time></div><small>{e.actorName}</small>{e.detail&&<p>{e.detail}</p>}</div></li>)}</ol> : <Empty compact icon={Layers} title="El historial empieza contigo" text="Cada registro, asignación y reparación aparecerá aquí."/>; }
