"use client";
import { useState } from "react";
import "./collection.css";
import { ordersClosed } from "./deadline";

type Selection = {
  name: string;
  variant: string;
  qty: number;
  unitPrice: number;
};
type Add = (selection: Selection) => void;

function Buy({
  name,
  options,
  add,
}: {
  name: string;
  options: { label: string; price: number }[];
  add: Add;
}) {
  const [index, setIndex] = useState(0);
  const [quantity, setQuantity] = useState("1");
  const selected = options[index];
  return (
    <details className="candy-choice">
      <summary aria-label={`Escolher ${name}`}><strong className="catalog-summary-action">Escolher <span aria-hidden="true">⌄</span></strong></summary>
    <form
      className="candy-buy"
      onSubmit={(event) => {
        event.preventDefault();
        if (ordersClosed()) return;
        add({
          name,
          variant: selected.label,
          qty: Number(quantity),
          unitPrice: selected.price,
        });
      }}
    >
      {options.length > 1 && (
        <label>
          Opção
          <select
            value={index}
            onChange={(e) => setIndex(Number(e.target.value))}
          >
            {options.map((option, i) => (
              <option key={option.label} value={i}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
      )}
      <label>
        Quantidade
        <input
          type="number"
          min="1"
          step="1"
          required
          value={quantity}
          onChange={(e) => setQuantity(e.target.value)}
        />
      </label>
      <button className="candy-cta" disabled={ordersClosed()}>
        {ordersClosed() ? "Encomendas encerradas" : "Adicionar ao pedido"}
      </button>
    </form>
    </details>
  );
}

const collectionPhotos = [
  ["dois-amores", "Chocotone Dois Amores"],
  ["mini-chocotones-nos-quatro-sabores", "Mini chocotones"],
  ["sensacao-de-morango", "Sensação de Morango"],
  ["bombom-de-uva", "Bombom de Uva"],
  ["caixa-encanto", "Caixa Encanto"],
  ["caixa-arvore-de-natal", "Caixa Árvore de Natal"],
];

export function NatalShowcase() {
  return (
    <section className="home-category-section home-photo-section home-natal-preview" aria-labelledby="colecao-natal">
      <div className="home-category-heading home-photo-heading">
        <h2 id="colecao-natal">Coleção de Natal</h2>
        <a className="home-category-cta" href="/natal">
          Ver opções e valores <span aria-hidden="true">→</span>
        </a>
      </div>
      <div className="home-photo-gallery">
        {collectionPhotos.map(([file, label]) => (
          <a key={file} href="/natal" aria-label={`Ver ${label} na coleção de Natal`}>
            <img src={`/assets/natal/${file}.webp`} alt={label} />
          </a>
        ))}
      </div>
    </section>
  );
}

export function Collection({
  add,
  openCart,
}: {
  add: Add;
  openCart: () => void;
}) {
  return (
    <div className="natal">
      <header>
        <div className="candy-brand">
          Brigadeiro &amp; Beijinho<small>Doceria artesanal</small>
        </div>
        <nav aria-label="Categorias de Natal">
          <a href="#chocotones">Chocotones</a>
          <a href="#sobremesas">Sobremesas</a>
          <a href="#mimos">Mimos</a>
          <a href="#encomendas">Como encomendar</a>
        </nav>
      </header>
      <div className="candy-hero">
        <div className="candy-herotext">
          <div className="candy-eyebrow">Coleção especial · Natal 2026</div>
          <h1>
            Um Natal
            <br />
            <em>mais doce.</em>
          </h1>
          <p>
            Sabores que encantam, presentes que surpreendem e momentos para
            compartilhar.
          </p>
          <a className="candy-cta" href="#chocotones">
            Conheça a coleção
          </a>
        </div>
        <img
          alt="Coleção de chocotones Candy Colors"
          className="candy-heroimg"
          src="/assets/natal/colecao-de-chocotones-candy-colors.webp"
        />
      </div>
      <div className="candy-navcat">
        <a href="#chocotones">Chocotones recheados</a>
        <a href="#sobremesas">Sobremesas</a>
        <a href="#mimos">Mimos natalinos</a>
      </div>
      <div className="candy-main">
        <section id="chocotones">
          <div className="candy-sectiontitle">
            <div>
              <div className="candy-eyebrow">Para compartilhar</div>
              <h2>Chocotones recheados</h2>
            </div>
            <p>Grande · 580 g</p>
          </div>
          <div className="candy-grid">
            <article className="candy-product">
              <img alt="Dois Amores" src="/assets/natal/dois-amores.webp" />
              <div className="candy-info">
                <h3>Dois Amores</h3>
                <p>Brigadeiro de chocolate e brigadeiro de Ninho.</p>
                <div className="candy-prices">
                  <div>
                    <small>Grande · 580 g</small>
                    <strong>R$ 79,90</strong>
                  </div>
                </div>
                <Buy
                  name="Chocotone Dois Amores"
                  options={[{ label: "Grande · 580 g", price: 79.9 }]}
                  add={add}
                />
              </div>
            </article>
            <article className="candy-product">
              <img
                alt="Ninho com Nutella"
                src="/assets/natal/ninho-com-nutella.webp"
              />
              <div className="candy-info">
                <h3>Ninho com Nutella</h3>
                <p>Brigadeiro cremoso de Ninho e Nutella.</p>
                <div className="candy-prices">
                  <div>
                    <small>Grande · 580 g</small>
                    <strong>R$ 89,90</strong>
                  </div>
                </div>
                <Buy
                  name="Chocotone Ninho com Nutella"
                  options={[{ label: "Grande · 580 g", price: 89.9 }]}
                  add={add}
                />
              </div>
            </article>
            <article className="candy-product">
              <img
                alt="Ferrero Rocher"
                src="/assets/natal/ferrero-rocher.webp"
              />
              <div className="candy-info">
                <h3>Ferrero Rocher</h3>
                <p>
                  Brigadeiro de chocolate, Nutella e pedaços de Ferrero Rocher.
                </p>
                <div className="candy-prices">
                  <div>
                    <small>Grande · 580 g</small>
                    <strong>R$ 99,90</strong>
                  </div>
                </div>
                <Buy
                  name="Chocotone Ferrero Rocher"
                  options={[{ label: "Grande · 580 g", price: 99.9 }]}
                  add={add}
                />
              </div>
            </article>
            <article className="candy-product">
              <img alt="Kinder" src="/assets/natal/kinder.webp" />
              <div className="candy-info">
                <h3>Kinder</h3>
                <p>Creme Kinder, Nutella e pedaços de Kinder Bueno.</p>
                <div className="candy-prices">
                  <div>
                    <small>Grande · 580 g</small>
                    <strong>R$ 99,90</strong>
                  </div>
                </div>
                <Buy
                  name="Chocotone Kinder"
                  options={[{ label: "Grande · 580 g", price: 99.9 }]}
                  add={add}
                />
              </div>
            </article>
          </div>
          <div className="candy-mini">
            <img
              alt="Mini chocotones nos quatro sabores"
              src="/assets/natal/mini-chocotones-nos-quatro-sabores.webp"
            />
            <div>
              <div className="candy-eyebrow">
                Pequenos no tamanho, grandes no sabor
              </div>
              <h3>Mini chocotones</h3>
              <p>
                120 g · Disponíveis nos quatro sabores: Dois Amores, Ninho com
                Nutella, Ferrero Rocher e Kinder.
              </p>
              <strong>R$ 25,90</strong>
              <p>cada unidade</p>
              <Buy
                name="Mini chocotones"
                options={[
                  { label: "Dois Amores · 120 g", price: 25.9 },
                  { label: "Ninho com Nutella · 120 g", price: 25.9 },
                  { label: "Ferrero Rocher · 120 g", price: 25.9 },
                  { label: "Kinder · 120 g", price: 25.9 },
                ]}
                add={add}
              />
            </div>
          </div>
        </section>
        <section id="sobremesas">
          <div className="candy-sectiontitle">
            <div>
              <div className="candy-eyebrow">Para a sua ceia</div>
              <h2>Sobremesas</h2>
            </div>
            <p>Travessa P · 850 g   |   M · 1,7 kg</p>
          </div>
          <div className="candy-grid candy-desserts">
            <article className="candy-product">
              <img
                alt="Sensação de Morango"
                src="/assets/natal/sensacao-de-morango.webp"
              />
              <div className="candy-info">
                <h3>Sensação de Morango</h3>
                <p>
                  Massa de chocolate, brigadeiro de Ninho, morangos frescos e
                  brigadeiro de chocolate.
                </p>
                <div className="candy-prices">
                  <div>
                    <small>P · 850 g</small>
                    <strong>R$ 89,90</strong>
                  </div>
                  <div>
                    <small>M · 1,7 kg</small>
                    <strong>R$ 149,90</strong>
                  </div>
                </div>
                <Buy
                  name="Sensação de Morango"
                  options={[
                    { label: "P · 850 g", price: 89.9 },
                    { label: "M · 1,7 kg", price: 149.9 },
                  ]}
                  add={add}
                />
              </div>
            </article>
            <article className="candy-product">
              <img alt="Bombom de Uva" src="/assets/natal/bombom-de-uva.webp" />
              <div className="candy-info">
                <h3>Bombom de Uva</h3>
                <p>
                  Brigadeiro de Ninho, uvas verdes sem sementes e ganache de
                  chocolate.
                </p>
                <div className="candy-prices">
                  <div>
                    <small>P · 850 g</small>
                    <strong>R$ 89,90</strong>
                  </div>
                  <div>
                    <small>M · 1,7 kg</small>
                    <strong>R$ 149,90</strong>
                  </div>
                </div>
                <Buy
                  name="Bombom de Uva"
                  options={[
                    { label: "P · 850 g", price: 89.9 },
                    { label: "M · 1,7 kg", price: 149.9 },
                  ]}
                  add={add}
                />
              </div>
            </article>
            <article className="candy-product">
              <img
                alt="Trufada de Maracujá"
                src="/assets/natal/trufada-de-maracuja.webp"
              />
              <div className="candy-info">
                <h3>Trufada de Maracujá</h3>
                <p>
                  Massa de chocolate, brigadeiro de chocolate e mousse de
                  maracujá.
                </p>
                <div className="candy-prices">
                  <div>
                    <small>P · 850 g</small>
                    <strong>R$ 79,90</strong>
                  </div>
                  <div>
                    <small>M · 1,7 kg</small>
                    <strong>R$ 129,90</strong>
                  </div>
                </div>
                <Buy
                  name="Trufada de Maracujá"
                  options={[
                    { label: "P · 850 g", price: 79.9 },
                    { label: "M · 1,7 kg", price: 129.9 },
                  ]}
                  add={add}
                />
              </div>
            </article>
            <article className="candy-product">
              <img
                alt="Torta de Limão"
                src="/assets/natal/torta-de-limao.webp"
              />
              <div className="candy-info">
                <h3>Torta de Limão</h3>
                <p>
                  Camadas de biscoito maisena, mousse de limão e ganache de
                  chocolate.
                </p>
                <div className="candy-prices">
                  <div>
                    <small>P · 850 g</small>
                    <strong>R$ 79,90</strong>
                  </div>
                  <div>
                    <small>M · 1,7 kg</small>
                    <strong>R$ 129,90</strong>
                  </div>
                </div>
                <Buy
                  name="Torta de Limão"
                  options={[
                    { label: "P · 850 g", price: 79.9 },
                    { label: "M · 1,7 kg", price: 129.9 },
                  ]}
                  add={add}
                />
              </div>
            </article>
            <article className="candy-product">
              <img alt="Banoffee" src="/assets/natal/banoffee.webp" />
              <div className="candy-info">
                <h3>Banoffee</h3>
                <p>
                  Biscoito triturado, doce de leite, bananas frescas, chantilly
                  e canela.
                </p>
                <div className="candy-prices">
                  <div>
                    <small>P · 850 g</small>
                    <strong>R$ 79,90</strong>
                  </div>
                  <div>
                    <small>M · 1,7 kg</small>
                    <strong>R$ 129,90</strong>
                  </div>
                </div>
                <Buy
                  name="Banoffee"
                  options={[
                    { label: "P · 850 g", price: 79.9 },
                    { label: "M · 1,7 kg", price: 129.9 },
                  ]}
                  add={add}
                />
              </div>
            </article>
          </div>
        </section>
        <section id="mimos">
          <div className="candy-sectiontitle">
            <div>
              <div className="candy-eyebrow">Presentes cheios de carinho</div>
              <h2>Mimos natalinos</h2>
            </div>
            <p>Embalagens da coleção Candy Colors</p>
          </div>
          <div className="candy-grid">
            <article className="candy-product">
              <img
                alt="Card Doce Natal"
                src="/assets/natal/card-doce-natal.webp"
              />
              <div className="candy-info">
                <h3>Card Doce Natal</h3>
                <p>Um brigadeiro artesanal em card natalino com blister.</p>
                <div className="candy-prices">
                  <div>
                    <small>Unidade</small>
                    <strong>R$ 5,90</strong>
                  </div>
                </div>
                <Buy
                  name="Card Doce Natal"
                  options={[{ label: "Unidade", price: 5.9 }]}
                  add={add}
                />
              </div>
            </article>
            <article className="candy-product">
              <img alt="Caixa Mimo" src="/assets/natal/caixa-mimo.webp" />
              <div className="candy-info">
                <h3>Caixa Mimo</h3>
                <p>4 docinhos de brigadeiro e/ou Ninho.</p>
                <div className="candy-prices">
                  <div>
                    <small>Unidade</small>
                    <strong>R$ 19,90</strong>
                  </div>
                </div>
                <Buy
                  name="Caixa Mimo"
                  options={[
                    { label: "Brigadeiro", price: 19.9 },
                    { label: "Ninho", price: 19.9 },
                    { label: "Brigadeiro e Ninho", price: 19.9 },
                  ]}
                  add={add}
                />
              </div>
            </article>
            <article className="candy-product">
              <img alt="Caixa Encanto" src="/assets/natal/caixa-encanto.webp" />
              <div className="candy-info">
                <h3>Caixa Encanto</h3>
                <p>8 docinhos de brigadeiro e/ou Ninho.</p>
                <div className="candy-prices">
                  <div>
                    <small>Unidade</small>
                    <strong>R$ 25,90</strong>
                  </div>
                </div>
                <Buy
                  name="Caixa Encanto"
                  options={[
                    { label: "Brigadeiro", price: 25.9 },
                    { label: "Ninho", price: 25.9 },
                    { label: "Brigadeiro e Ninho", price: 25.9 },
                  ]}
                  add={add}
                />
              </div>
            </article>
            <article className="candy-product">
              <img
                alt="Caixa Árvore de Natal"
                src="/assets/natal/caixa-arvore-de-natal.webp"
              />
              <div className="candy-info">
                <h3>Caixa Árvore de Natal</h3>
                <p>
                  Árvore de chocolate recheada com brigadeiro e Ninho. 70 g.
                </p>
                <div className="candy-prices">
                  <div>
                    <small>Unidade</small>
                    <strong>R$ 21,90</strong>
                  </div>
                </div>
                <Buy
                  name="Caixa Árvore de Natal"
                  options={[{ label: "Unidade", price: 21.9 }]}
                  add={add}
                />
              </div>
            </article>
            <article className="candy-product">
              <img
                alt="Chocotone Bites"
                src="/assets/natal/chocotone-bites.webp"
              />
              <div className="candy-info">
                <h3>Chocotone Bites</h3>
                <p>Pedacinhos de chocotone banhados em chocolate. 80 g.</p>
                <div className="candy-prices">
                  <div>
                    <small>Unidade</small>
                    <strong>R$ 19,90</strong>
                  </div>
                </div>
                <Buy
                  name="Chocotone Bites"
                  options={[{ label: "Unidade", price: 19.9 }]}
                  add={add}
                />
              </div>
            </article>
            <article className="candy-product">
              <img
                alt="Caixa Mix Premium — foto ilustrativa"
                src="/assets/natal/caixa-mix-premium-foto-ilustrativa.webp"
              />
              <div className="candy-info">
                <h3>Caixa Mix Premium</h3>
                <p>
                  25 docinhos e bombons: nozes, Ninho com Nutella, pistache,
                  coco e Ferrero.
                </p>
                <div className="candy-prices">
                  <div>
                    <small>Unidade</small>
                    <strong>R$ 99,90</strong>
                  </div>
                </div>
                <small className="candy-notice">Foto ilustrativa.</small>
                <Buy
                  name="Caixa Mix Premium"
                  options={[{ label: "Unidade", price: 99.9 }]}
                  add={add}
                />
              </div>
            </article>
          </div>
        </section>
        <div className="candy-order" id="encomendas">
          <h2>Garanta um Natal mais doce</h2>
          <p>
            Encomendas até 22/12/2026 · Reserva mediante pagamento antecipado de
            60%.
          </p>
          <p>
            Pix ou cartão de crédito via link. Retirada e entrega mediante
            agendamento. Taxa de entrega calculada pelo CEP.
          </p>
          <button className="candy-cta" onClick={openCart}>
            Revisar meu pedido
          </button>
        </div>
      </div>
      <footer>
        Brigadeiro &amp; Beijinho · (31) 97341-6110 ·
        @doceria_brigadeiro_beijinho
      </footer>
    </div>
  );
}
