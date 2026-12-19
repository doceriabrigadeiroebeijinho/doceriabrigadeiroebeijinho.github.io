'use client';

import { useState } from 'react';
import type { FormEvent } from 'react';
import { requestFreight, normalizeCep, formatFreight, freightMessage } from './freight-quote';
import type { FreightResult } from './freight-quote';
import './freight-calculator.css';

const whatsapp = 'https://wa.me/5531973416110?text=' + encodeURIComponent('Olá! Gostaria de ajuda para conferir a taxa de entrega.');

export default function FreightCalculator({ admin = false }: { admin?: boolean }) {
  const [mode, setMode] = useState<'cep' | 'address'>('cep');
  const [cep, setCep] = useState('');
  const [number, setNumber] = useState('');
  const [address, setAddress] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<FreightResult | null>(null);
  const [error, setError] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [copyStatus, setCopyStatus] = useState('');

  function clearResult() {
    setResult(null); setError(''); setConfirmed(false); setCopyStatus('');
  }

  async function calculate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    clearResult(); setBusy(true);
    try {
      setResult(await requestFreight(admin && mode === 'address' ? { address } : { cep, number }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível calcular a entrega.');
    } finally { setBusy(false); }
  }

  async function copy() {
    if (!confirmed || !result || result.approximate) return;
    try {
      await navigator.clipboard.writeText(freightMessage(result.fee));
      setCopyStatus('Mensagem copiada.');
    } catch {
      setCopyStatus('Não foi possível copiar automaticamente. Selecione e copie a mensagem abaixo.');
    }
  }

  const formattedCep = cep.length > 5 ? cep.slice(0, 5) + '-' + cep.slice(5) : cep;

  return <section className="freight-tool" aria-label="Calculadora de frete">
    {admin ? <h2>Calcular frete</h2> : <h1>Consultar taxa de entrega</h1>}
    <p>{admin ? 'Consulte o frete sem cadastrar um pedido. Informe o CEP e número ou cole o endereço completo do WhatsApp.' : 'Informe seu CEP e o número do imóvel para consultar o valor da entrega antes de fazer o pedido.'}</p>
    <form onSubmit={calculate}>
      <fieldset disabled={busy}>
        {admin && <div className="freight-modes" role="group" aria-label="Forma de consulta">
          <button className={mode === 'cep' ? '' : 'soft'} type="button" aria-pressed={mode === 'cep'} onClick={() => {setMode('cep'); clearResult();}}>CEP e número</button>
          <button className={mode === 'address' ? '' : 'soft'} type="button" aria-pressed={mode === 'address'} onClick={() => {setMode('address'); clearResult();}}>Endereço completo</button>
        </div>}
        {admin && mode === 'address' ? <label>Endereço completo<textarea rows={3} required maxLength={500} placeholder="Rua, número, bairro, cidade e estado" value={address} onChange={e => {setAddress(e.target.value); clearResult();}}/></label> :
          <div className="freight-fields">
            <label>CEP<input required inputMode="numeric" autoComplete="postal-code" placeholder="00000-000" pattern="[0-9]{5}-?[0-9]{3}" maxLength={9} value={formattedCep} onChange={e => {setCep(normalizeCep(e.target.value)); clearResult();}}/></label>
            <label>Número do imóvel<input required maxLength={30} placeholder="Ex.: 100" value={number} onChange={e => {setNumber(e.target.value); clearResult();}}/></label>
          </div>}
        <button className="freight-submit" type="submit">{busy ? 'Calculando…' : 'Calcular taxa de entrega'}</button>
      </fieldset>
    </form>
    {error && <div className="freight-notice" role="alert">{error}{!admin && <p><a href={whatsapp} target="_blank" rel="noopener noreferrer">Solicitar ajuda pelo WhatsApp</a></p>}</div>}
    {result && <div className="freight-result" aria-live="polite">
      <span>{result.approximate ? 'Estimativa de entrega' : 'Taxa de entrega'}</span>
      <strong className="freight-value">{formatFreight(result.fee)}</strong>
      <p><b>Endereço localizado:</b> {result.locatedAddress}</p>
      {result.approximate ? <div className="freight-notice">A localização é aproximada. {admin ? 'Confira o endereço antes de informar um valor definitivo.' : 'A equipe precisa confirmar o valor antes de fechar o pedido.'}</div> : <p>Confira se o endereço localizado corresponde ao imóvel informado.</p>}
      {admin && !result.approximate && <>
        <label className="freight-confirm"><input type="checkbox" checked={confirmed} onChange={e => {setConfirmed(e.target.checked); setCopyStatus('');}}/> Conferi o endereço localizado.</label>
        <label>Mensagem para o cliente<textarea readOnly rows={2} value={freightMessage(result.fee)}/></label>
        <button type="button" disabled={!confirmed} onClick={copy}>Copiar mensagem</button>
        {copyStatus && <p role="status">{copyStatus}</p>}
      </>}
      {!admin && <div className="freight-links"><a href="/" className="freight-primary-link">Ver cardápio</a><a href={whatsapp} target="_blank" rel="noopener noreferrer">Falar com a equipe</a></div>}
    </div>}
    {!admin && <small>A consulta não reserva data nem confirma encomenda. O valor é calculado antes de eventuais cupons aplicados ao pedido.</small>}
  </section>;
}
