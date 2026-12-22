"use client";

import { useState } from "react";

const plans = [
  {
    name: "Inicio",
    variant: "start",
    monthlyAmount: "79",
    annualReference: "948",
    annualAmount: "853.20",
    annualSavings: "94.80",
    annualSavingsPercent: 10,
    features: [
      { label: "Referencia comercial: 1 negocio", comingSoon: false },
      { label: "Crea y publica encuestas", comingSoon: false },
      { label: "Comparte por NFC, QR o enlace", comingSoon: false },
      { label: "Consulta respuestas y métricas", comingSoon: false },
    ],
  },
  {
    name: "Crecimiento",
    variant: "growth",
    monthlyAmount: "149",
    annualReference: "1788",
    annualAmount: "1519.80",
    annualSavings: "268.20",
    annualSavingsPercent: 15,
    features: [
      { label: "Referencia comercial: 1 negocio", comingSoon: false },
      { label: "Todas las funciones de Inicio", comingSoon: false },
      { label: "IA para clasificar y priorizar problemas", comingSoon: true },
      { label: "Detección de tendencias predictivas", comingSoon: true },
    ],
  },
  {
    name: "Escala",
    variant: "scale",
    monthlyAmount: "299",
    annualReference: "3588",
    annualAmount: "3229.20",
    annualSavings: "358.80",
    annualSavingsPercent: 10,
    features: [
      { label: "Referencia comercial: 2 a 4 negocios", comingSoon: false },
      { label: "Todas las funciones de Crecimiento", comingSoon: false },
      { label: "IA para clasificar y priorizar problemas y detectar tendencias predictivas", comingSoon: true },
      { label: "Gestión multinegocio", comingSoon: true },
    ],
  },
];

export function LandingPricing() {
  const [annualBilling, setAnnualBilling] = useState(false);

  return (
    <>
      <div className="landing-pricing-heading" data-landing-reveal>
        <h2 id="plans-title">Planes</h2>
        <div aria-label="Período de los precios" className="landing-billing-toggle" data-annual={annualBilling} role="group">
          <button aria-pressed={!annualBilling} onClick={() => setAnnualBilling(false)} type="button">Mensual</button>
          <button aria-pressed={annualBilling} onClick={() => setAnnualBilling(true)} type="button">Anual</button>
        </div>
      </div>
      <div className="landing-plans">
        {plans.map((plan, index) => (
          <article aria-labelledby={`plan-${plan.variant}`} className={`landing-plan landing-plan-${plan.variant}`} data-landing-order={index} data-landing-reveal key={plan.name}>
            <div className="landing-plan-heading">
              <h3 id={`plan-${plan.variant}`}>{plan.name}</h3>
              {plan.variant === "growth" && <span className="landing-plan-badge">Mejor valor</span>}
            </div>
            <div className="landing-plan-pricing" key={annualBilling ? "annual" : "monthly"}>
              {annualBilling && <p className="landing-plan-reference"><span className="landing-visually-hidden">Precio anual antes del descuento: </span><s>Q{plan.annualReference}/año</s></p>}
              <p className="landing-plan-price"><span>Q</span><strong>{annualBilling ? plan.annualAmount : plan.monthlyAmount}</strong><span>/{annualBilling ? "año" : "mes"}</span></p>
              {annualBilling && <p className="landing-plan-savings">Ahorra Q{plan.annualSavings} ({plan.annualSavingsPercent}%)</p>}
            </div>
            <ul role="list">
              {plan.features.map((feature) => (
                <li key={feature.label}>
                  <svg aria-hidden="true" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.7" viewBox="0 0 24 24">
                    {feature.comingSoon ? <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></> : <path d="m5 12 4 4L19 6" />}
                  </svg>
                  <span>{feature.comingSoon && <><strong>Próximamente:</strong> </>}{feature.label}</span>
                </li>
              ))}
            </ul>
          </article>
        ))}
      </div>
      <p className="landing-visually-hidden" role="status">
        {annualBilling
          ? "Precios anuales: Inicio, Q853.20; Crecimiento, Q1519.80; Escala, Q3229.20."
          : "Precios mensuales: Inicio, Q79; Crecimiento, Q149; Escala, Q299."}
      </p>
    </>
  );
}
