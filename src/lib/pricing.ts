// Preço do pedido calculado no servidor. O navegador só diz QUAIS itens e opções; o valor vem do cardápio.
import { supabaseAdmin } from "@/lib/supabase";
import { menuItems as cardapioLocal, type MenuOptionGroup } from "@/data/menu";

export type CartLine = {
  itemId: string;
  quantity: number;
  selectedOptions?: { groupId: string; optionId: string }[];
};

export type PricedLine = {
  itemId: string;
  name: string;
  image: string;
  quantity: number;
  unitPrice: number;
  selectedOptions: { groupId: string; groupName: string; optionId: string; optionName: string; price: number }[];
};

export class PricingError extends Error {}

const centavos = (v: number) => Math.round(v * 100);
const MAX_QTD_ITEM = 50;
const MAX_LINHAS = 60;

type ItemCardapio = { id: string; name: string; image: string; price: number; active: boolean; groups: MenuOptionGroup[] };

async function carregarItens(ids: string[]): Promise<Map<string, ItemCardapio>> {
  const mapa = new Map<string, ItemCardapio>();
  const { data } = await supabaseAdmin.from("menu_items").select("id, name, image, price, active, option_groups").in("id", ids);
  for (const i of data ?? []) {
    mapa.set(String(i.id), {
      id: String(i.id), name: String(i.name), image: String(i.image ?? ""), price: Number(i.price), active: i.active !== false,
      groups: Array.isArray(i.option_groups) ? (i.option_groups as MenuOptionGroup[]) : []
    });
  }
  // Itens fixos do código (destaques da página inicial) que não estejam no banco.
  for (const i of cardapioLocal) {
    if (ids.includes(i.id) && !mapa.has(i.id)) {
      mapa.set(i.id, { id: i.id, name: i.name, image: i.image, price: i.price, active: i.active !== false, groups: i.optionGroups ?? [] });
    }
  }
  return mapa;
}

/** Confere itens, quantidades e opções e devolve o subtotal (em reais) calculado pelo cardápio. */
export async function priceCart(lines: unknown): Promise<{ lines: PricedLine[]; subtotal: number }> {
  if (!Array.isArray(lines) || lines.length === 0) throw new PricingError("Carrinho vazio.");
  if (lines.length > MAX_LINHAS) throw new PricingError("Carrinho grande demais.");

  const pedidos = lines.map((l) => l as CartLine);
  for (const l of pedidos) {
    if (typeof l?.itemId !== "string" || !l.itemId) throw new PricingError("Item inválido no carrinho.");
    if (!Number.isInteger(l.quantity) || l.quantity < 1 || l.quantity > MAX_QTD_ITEM) {
      throw new PricingError("Quantidade inválida no carrinho.");
    }
  }

  const itens = await carregarItens(Array.from(new Set(pedidos.map((l) => l.itemId))));
  let totalCentavos = 0;
  const precificadas: PricedLine[] = [];

  for (const l of pedidos) {
    const item = itens.get(l.itemId);
    if (!item || !item.active || !Number.isFinite(item.price) || item.price < 0) {
      throw new PricingError("Um item do carrinho não está mais disponível. Atualize o cardápio.");
    }
    const escolhidas = Array.isArray(l.selectedOptions) ? l.selectedOptions : [];
    const porGrupo = new Map<string, number>();
    const opcoes: PricedLine["selectedOptions"] = [];
    let unit = centavos(item.price);

    for (const s of escolhidas) {
      const grupo = item.groups.find((g) => g.id === s?.groupId);
      const opcao = grupo?.options.find((o) => o.id === s?.optionId);
      if (!grupo || !opcao) throw new PricingError("Opção inválida para " + item.name + ".");
      const n = (porGrupo.get(grupo.id) ?? 0) + 1;
      porGrupo.set(grupo.id, n);
      const max = grupo.type === "single" ? 1 : grupo.maxSelections ?? grupo.options.length;
      if (n > max) throw new PricingError("Opções demais em " + grupo.name + ".");
      const preco = Number(opcao.price ?? 0);
      if (!Number.isFinite(preco) || preco < 0) throw new PricingError("Opção inválida para " + item.name + ".");
      unit += centavos(preco);
      opcoes.push({ groupId: grupo.id, groupName: grupo.name, optionId: opcao.id, optionName: opcao.name, price: preco });
    }
    for (const g of item.groups) {
      if (g.required && !porGrupo.get(g.id)) throw new PricingError("Escolha " + g.name + " em " + item.name + ".");
    }

    totalCentavos += unit * l.quantity;
    precificadas.push({ itemId: item.id, name: item.name, image: item.image, quantity: l.quantity, unitPrice: unit / 100, selectedOptions: opcoes });
  }

  return { lines: precificadas, subtotal: totalCentavos / 100 };
}

type Promo = { id: string; name?: string; type: string; value: number; min_order: number; start_at: string | null; end_at: string | null; max_uses: number | null; uses_count: number };

/** Confere o cupom e calcula o desconto sobre o subtotal do servidor. */
export async function checkCoupon(code: unknown, subtotal: number): Promise<{ promo: Promo; discount: number } | { error: string }> {
  const codigo = typeof code === "string" ? code.toUpperCase().trim().slice(0, 40) : "";
  if (!codigo) return { error: "Código não informado" };
  const { data: promo } = await supabaseAdmin.from("promotions").select("*").eq("code", codigo).eq("active", true).maybeSingle();
  if (!promo) return { error: "Cupom inválido ou expirado" };
  const agora = new Date();
  if (promo.start_at && new Date(promo.start_at) > agora) return { error: "Cupom ainda não está ativo" };
  if (promo.end_at && new Date(promo.end_at) < agora) return { error: "Cupom expirado" };
  if (promo.max_uses !== null && promo.uses_count >= promo.max_uses) return { error: "Cupom esgotado" };
  if (subtotal < Number(promo.min_order ?? 0)) {
    return { error: `Pedido mínimo de R$ ${Number(promo.min_order).toFixed(2)} para este cupom` };
  }
  let discount = 0;
  if (promo.type === "percent") discount = (subtotal * Math.min(Math.max(Number(promo.value), 0), 100)) / 100;
  else if (promo.type === "fixed") discount = Math.min(Math.max(Number(promo.value), 0), subtotal);
  return { promo: promo as Promo, discount: Math.round(discount * 100) / 100 };
}

/** Conta o uso do cupom sem passar do limite, mesmo com pedidos ao mesmo tempo. */
export async function claimCoupon(promo: Promo): Promise<boolean> {
  let atual = promo.uses_count ?? 0;
  for (let tentativa = 0; tentativa < 5; tentativa++) {
    if (promo.max_uses !== null && atual >= promo.max_uses) return false;
    const { data } = await supabaseAdmin
      .from("promotions")
      .update({ uses_count: atual + 1 })
      .eq("id", promo.id)
      .eq("uses_count", atual)
      .select("uses_count");
    if (data?.length) return true;
    const { data: agora } = await supabaseAdmin.from("promotions").select("uses_count").eq("id", promo.id).maybeSingle();
    if (!agora) return false;
    atual = Number(agora.uses_count ?? 0);
  }
  return false;
}

export async function releaseCoupon(promoId: string): Promise<void> {
  for (let tentativa = 0; tentativa < 5; tentativa++) {
    const { data: agora } = await supabaseAdmin.from("promotions").select("uses_count").eq("id", promoId).maybeSingle();
    const atual = Number(agora?.uses_count ?? 0);
    if (atual <= 0) return;
    const { data } = await supabaseAdmin.from("promotions").update({ uses_count: atual - 1 }).eq("id", promoId).eq("uses_count", atual).select("id");
    if (data?.length) return;
  }
}
