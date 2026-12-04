const RATE_PER_KM = 1;
const ROUNDING_STEP = 2;
const MAX_RADIUS_KM = 50;
const ORIGIN = { lat: -20.0109557, lon: -44.0094064 } as const;
const TIMEOUT = 5000;

type C = { lat: number; lon: number };
type Located = C & { locatedAddress: string; approximate: boolean };

function validCoordinates(lat: unknown, lon: unknown): boolean {
  if (lat == null || lon == null || String(lat).trim() === "" || String(lon).trim() === "") return false;
  const a = Number(lat), b = Number(lon);
  return Number.isFinite(a) && Number.isFinite(b) && a >= -34 && a <= 6 && b >= -74 && b <= -28;
}

type CepData = {
  cep: string;
  street: string;
  neighborhood: string;
  city: string;
  state: string;
  latitude: number;
  longitude: number;
};

const digits = (value?: string) => (value ?? "").replace(/\D/g, "");

const fetchWithTimeout = async (url: string) => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT);

  try {
    return await fetch(url, {
      signal: controller.signal,
      cache: "no-store",
      headers: { Accept: "application/json", "User-Agent": "DoceriaBrigadeiroEBeijinho/1.0 (https://doceriabrigadeiroebeijinho.com.br)" },
    });
  } finally {
    clearTimeout(timer);
  }
};

async function geocodeAddress(address: string): Promise<Located | null> {
  const query = address.trim();
  if (!query) return null;

  // Tentativa 1: Nominatim/OpenStreetMap. Informamos um User-Agent explícito
  // para evitar recusas do serviço e identificamos a aplicação corretamente.
  try {
    const url = new URL("https://nominatim.openstreetmap.org/search");
    url.searchParams.set("format", "jsonv2");
    url.searchParams.set("q", query);
    url.searchParams.set("limit", "1");
    url.searchParams.set("countrycodes", "br");
    url.searchParams.set("addressdetails", "1");

    const response = await fetchWithTimeout(url.toString());
    if (response.ok) {
      const data = (await response.json()) as Array<{
        lat?: string;
        lon?: string;
        display_name?: string;
        address?: { house_number?: string };
      }>;

      const latitude = Number(data[0]?.lat);
      const longitude = Number(data[0]?.lon);

      if (validCoordinates(data[0]?.lat, data[0]?.lon)) {
        return { lat: latitude, lon: longitude, locatedAddress: data[0]?.display_name || query, approximate: !data[0]?.address?.house_number };
      }
    }
  } catch {
    // Segue para o segundo provedor.
  }

  // Tentativa 2: Photon/Komoot, como fallback de geocodificação.
  try {
    const url = new URL("https://photon.komoot.io/api/");
    url.searchParams.set("q", query);
    url.searchParams.set("limit", "1");
    url.searchParams.set("bbox", "-74,-34,-28,6");
    url.searchParams.set("lat", String(ORIGIN.lat));
    url.searchParams.set("lon", String(ORIGIN.lon));

    const response = await fetchWithTimeout(url.toString());
    if (!response.ok) return null;

    const data = (await response.json()) as {
      features?: Array<{
        geometry?: {
          coordinates?: [number, number];
        };
        properties?: { name?: string; street?: string; housenumber?: string; district?: string; city?: string; state?: string; countrycode?: string };
      }>;
    };

    const coordinates = data.features?.[0]?.geometry?.coordinates;
    const longitude = Number(coordinates?.[0]);
    const latitude = Number(coordinates?.[1]);

    const p = data.features?.[0]?.properties;
    if (!validCoordinates(coordinates?.[1], coordinates?.[0]) || (p?.countrycode && p.countrycode.toUpperCase() !== "BR")) return null;
    const locatedAddress = [p?.street || p?.name, p?.housenumber, p?.district, p?.city, p?.state].filter(Boolean).join(", ") || query;
    return { lat: latitude, lon: longitude, locatedAddress, approximate: !p?.housenumber };
  } catch {
    return null;
  }
}

async function drivingDistanceKm(a: C, b: C): Promise<number | null> {
  const coordinates = [
    `${a.lon},${a.lat}`,
    `${b.lon},${b.lat}`,
  ].join(";");

  try {
    const response = await fetchWithTimeout(
      `https://router.project-osrm.org/route/v1/driving/${coordinates}?overview=false&alternatives=false&steps=false`,
    );

    if (!response.ok) return null;

    const data = (await response.json()) as {
      code?: string;
      routes?: Array<{ distance?: number }>;
    };

    const meters = data.routes?.[0]?.distance;

    if (data.code !== "Ok" || typeof meters !== "number" || !Number.isFinite(meters)) {
      return null;
    }

    return meters / 1000;
  } catch {
    return null;
  }
}

async function lookupBrasilApiV2(cep: string): Promise<CepData | null> {
  try {
    const response = await fetchWithTimeout(
      `https://brasilapi.com.br/api/cep/v2/${cep}`,
    );

    if (!response.ok) return null;

    const data = (await response.json()) as {
      cep?: string;
      street?: string;
      neighborhood?: string;
      city?: string;
      state?: string;
      location?: {
        coordinates?: {
          latitude?: string | number;
          longitude?: string | number;
        };
      };
    };

    const latitude = Number(data.location?.coordinates?.latitude);
    const longitude = Number(data.location?.coordinates?.longitude);

    if (
      !data.street ||
      !data.city ||
      !data.state ||
      !validCoordinates(data.location?.coordinates?.latitude, data.location?.coordinates?.longitude)
    ) {
      return null;
    }

    return {
      cep: digits(data.cep ?? cep),
      street: data.street,
      neighborhood: data.neighborhood ?? "",
      city: data.city,
      state: data.state,
      latitude,
      longitude,
    };
  } catch {
    return null;
  }
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      address?: string;
      cep?: string;
      street?: string;
      number?: string;
      neighborhood?: string;
      city?: string;
      state?: string;
      latitude?: number | null;
      longitude?: number | null;
    };

    const cep = digits(body.cep);
    const standalone = body.cep === undefined && body.number === undefined;
    const address = typeof body.address === "string" ? body.address.trim() : "";
    if (standalone ? !address : !/^\d{8}$/.test(cep)) {
      return Response.json({ error: standalone ? "Informe o endereço completo." : "Informe um CEP válido com 8 números." }, { status: 400 });
    }
    if (!standalone && !body.number?.trim()) {
      return Response.json({ error: "Informe o número do endereço para continuar." }, { status: 400 });
    }

    const validatedAddress = standalone ? address : [
      body.street?.trim(), body.number?.trim(), body.neighborhood?.trim(),
      body.city?.trim(), body.state?.trim(), cep, "Brasil",
    ].filter(Boolean).join(", ");

    // Procura primeiro o endereço completo; só usa coordenadas aproximadas
    // do CEP ou da rua se a localização exata falhar.
    let destination = await geocodeAddress(validatedAddress);
    if (!destination && !standalone) {
      const streetAddress = [body.street?.trim(), body.neighborhood?.trim(), body.city?.trim(), body.state?.trim(), "Brasil"].filter(Boolean).join(", ");
      if (body.street?.trim()) destination = await geocodeAddress(streetAddress);
      if (destination) destination.approximate = true;
      if (!destination && validCoordinates(body.latitude, body.longitude)) {
        destination = { lat: Number(body.latitude), lon: Number(body.longitude), locatedAddress: "Localização aproximada do CEP " + cep, approximate: true };
      }
      if (!destination) {
        const cepData = await lookupBrasilApiV2(cep);
        if (cepData) destination = { lat: cepData.latitude, lon: cepData.longitude, locatedAddress: "Localização aproximada do CEP " + cep, approximate: true };
      }
    }
    if (!destination) {
      return Response.json({ error: "Não conseguimos localizar este endereço. Confira rua, número, bairro e cidade e tente novamente." }, { status: 503 });
    }

    const oneWayKm = await drivingDistanceKm(ORIGIN, destination);

    if (oneWayKm === null) {
      return Response.json(
        {
          error:
            "Não foi possível calcular a rota de entrega agora. Tente novamente em alguns instantes.",
        },
        { status: 503 },
      );
    }

    if (oneWayKm > MAX_RADIUS_KM) {
      return Response.json(
        {
          error:
            "No momento, atendemos entregas em um raio de até 50 km da doceria.",
        },
        { status: 422 },
      );
    }

    // A taxa usa a distância real da rota de carro em ida + volta.
    // O valor final é arredondado para cima até o próximo valor par.
    const roundTripKm = oneWayKm * 2;
    const calculatedFee = roundTripKm * RATE_PER_KM;
    const fee = Math.ceil(calculatedFee / ROUNDING_STEP) * ROUNDING_STEP;

    return Response.json(
      {
        fee: Number(fee.toFixed(2)),
        oneWayKm,
        roundTripKm,
        locatedAddress: destination.locatedAddress,
        approximate: destination.approximate,
        freeShippingEligible: oneWayKm >= 0 && oneWayKm <= 12,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    return Response.json(
      { error: "Não foi possível calcular a entrega neste momento." },
      { status: 500 },
    );
  }
}
