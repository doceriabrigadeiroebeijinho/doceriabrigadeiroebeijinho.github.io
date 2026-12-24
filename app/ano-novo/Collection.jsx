"use client";
import { useState } from "react";
import { anoNovoDesserts } from "../../central/ano-novo.mjs";
import "./collection.css";

const money = value => value.toLocaleString("pt-BR", {style: "currency", currency: "BRL"});

function Dessert({ dessert, add, ready }) {
  const [size, setSize] = useState("0");
  const [quantity, setQuantity] = useState("1");
  const selected = dessert.options[Number(size)];
  const qty = Number(quantity);
  const valid = Number.isSafeInteger(qty) && qty >= 1 && qty <= 10000 && selected?.price > 0;
  return (
    <article className="new-year-product" id={`produto-${dessert.id}`}>
      <img src={dessert.image} alt={dessert.name} loading="lazy" />
      <div className="new-year-info">
        <h2>{dessert.name}</h2>
        <p>{dessert.description}</p>
        <div className="new-year-prices">
          {dessert.options.map(option => (
            <div key={option.label}><span>{option.label}</span><strong>{money(option.price)}</strong></div>
          ))}
        </div>
        <form className="new-year-buy" onSubmit={event => {
          event.preventDefault();
          if (!valid || !ready) return;
          add({id: dessert.id, name: dessert.orderName, variant: selected.label, type: "dessert", qty, step: 1, unitPrice: selected.price});
        }}>
          <label>Tamanho
            <select value={size} onChange={event => setSize(event.target.value)}>
              {dessert.options.map((option, index) => <option key={option.label} value={index}>{option.label} — {money(option.price)}</option>)}
            </select>
          </label>
          <label>Quantidade
            <input type="number" min="1" max="10000" step="1" required value={quantity} onChange={event => setQuantity(event.target.value)} />
          </label>
          <button type="submit" disabled={!valid || !ready}>Adicionar ao pedido{valid ? " · " + money(qty * selected.price) : ""}</button>
        </form>
      </div>
    </article>
  );
}

export default function AnoNovoCollection({ add, ready }) {
  return (
    <section className="new-year-collection" id="catalogo-produtos">
      <div className="new-year-heading">
        <span>Especial de Réveillon</span>
        <h1>Sobremesas de Ano Novo</h1>
        <p>Um novo ano começa ainda mais doce. Escolha sua sobremesa para compartilhar na ceia.</p>
        <p className="new-year-notice">Encomendas com no mínimo 72 horas de antecedência, sujeitas à confirmação de disponibilidade.</p>
      </div>
      <div className="new-year-grid">
        {anoNovoDesserts.map(dessert => <Dessert key={dessert.id} dessert={dessert} add={add} ready={ready} />)}
      </div>
    </section>
  );
}
