import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300",
};

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers });
}

export async function GET(request: Request) {
  try {
    const db = createAdminClient() as any;
    const siteOrigin = new URL(request.url).origin;
    const staticImagePrefix = "static/products/";

    const [categoriesResult, productsResult] = await Promise.all([
      db
        .from("categories")
        .select("id, name, parent_id, sort_order")
        .eq("is_active", true)
        .order("sort_order", { ascending: true })
        .order("name", { ascending: true }),
      db
        .from("products")
        .select(
          "id, name, description, retail_price, category_id, unit:units(name, code), product_images(storage_path, sort_order)",
        )
        .eq("is_active", true)
        .order("name", { ascending: true }),
    ]);

    if (categoriesResult.error) throw categoriesResult.error;
    if (productsResult.error) throw productsResult.error;

    const categories = categoriesResult.data ?? [];
    const categoryNames = new Map<string, string>(
      categories.map((category: { id: string; name: string }) => [
        category.id,
        category.name,
      ] as const),
    );

    const products = (productsResult.data ?? []).map((product: any) => {
      const sortedImages = [...(product.product_images ?? [])].sort(
        (a, b) => a.sort_order - b.sort_order,
      );
      const images = sortedImages
        .filter((item: any) => item.storage_path)
        .map((item: any) => {
          if (item.storage_path.startsWith(staticImagePrefix)) {
            const relative = item.storage_path.slice(staticImagePrefix.length).split("/").map(encodeURIComponent).join("/");
            return `${siteOrigin}/products/${relative}`;
          }
          return db.storage.from("product-images").getPublicUrl(item.storage_path).data.publicUrl;
        });
      const imageUrl = images[0] ?? null;

      const retailPrice = Number(product.retail_price ?? 0);

      return {
        id: product.id,
        name: product.name,
        description: product.description ?? "",
        images,
        categoryId: product.category_id,
        categoryName: categoryNames.get(product.category_id) ?? "Без категории",
        unit: product.unit?.name ?? product.unit?.code ?? null,
        price: retailPrice > 0 ? retailPrice : null,
        image: imageUrl,
      };
    });

    return NextResponse.json(
      {
        ok: true,
        updatedAt: new Date().toISOString(),
        categories,
        products,
      },
      { headers },
    );
  } catch (error) {
    console.error("Public catalog API error", error);
    return NextResponse.json(
      { ok: false, error: "Не удалось загрузить каталог" },
      { status: 500, headers: { ...headers, "Cache-Control": "no-store" } },
    );
  }
}
