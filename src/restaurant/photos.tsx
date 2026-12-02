import { prepareProductPhoto } from "@/lib/productPhoto";
import { useEffect, useState } from "react";
import { call, type MenuItem } from "./api";
import { ErrorMessage } from "./shared";

export function usePhotoPreview(file?: File) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    if (!file) {
      setUrl("");
      return;
    }
    const value = URL.createObjectURL(file);
    setUrl(value);
    return () => URL.revokeObjectURL(value);
  }, [file]);
  return url;
}
export function DishPhoto({
  url,
  name,
  className = "aspect-[4/3] w-full",
}: {
  url: string;
  name: string;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [url]);
  return failed ? (
    <p
      role="alert"
      className={
        "border border-line bg-sand p-4 text-sm text-mute " + className
      }
    >
      This dish photo could not load. Refresh the page to try again.
    </p>
  ) : (
    <img
      src={url}
      alt={name}
      loading="lazy"
      className={"object-cover " + className}
      onError={() => setFailed(true)}
    />
  );
}
export function DishPhotoEditor({
  item,
  onSaved,
}: {
  item: MenuItem;
  onSaved: () => Promise<unknown>;
}) {
  const [photo, setPhoto] = useState<File>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  const preview = usePhotoPreview(photo);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-4 items-start">
        {(preview || item.imageUrl) && (
          <DishPhoto
            url={preview || item.imageUrl!}
            name={photo ? "Your new photo of " + item.name : item.name}
            className="h-28 w-36"
          />
        )}
        <label className="text-sm grid gap-2">
          <span>
            {item.imageUrl
              ? "Change dish photo"
              : "Add a photo of the actual dish"}
          </span>
          <input
            aria-label={"Photo for " + item.name}
            className="input max-w-full"
            type="file"
            accept="image/jpeg,image/png,image/webp"
            capture="environment"
            disabled={busy}
            onChange={async (e) => {
              const value = e.target.files?.[0];
              e.target.value = "";
              if (!value) return;
              setBusy(true);
              setError(null);
              try {
                setPhoto(await prepareProductPhoto(value));
              } catch (e) {
                setError(e);
              } finally {
                setBusy(false);
              }
            }}
          />
        </label>
      </div>
      <ErrorMessage error={error} />
      {photo && (
        <div className="flex flex-wrap items-center gap-3">
          <button
            className="btn btn-primary"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              setError(null);
              try {
                const body = new FormData();
                body.append("photo", photo);
                await call(
                  "/restaurant/menu/" + item.id + "/photo",
                  "PUT",
                  body,
                );
                await onSaved();
                setPhoto(undefined);
              } catch (e) {
                setError(e);
              } finally {
                setBusy(false);
              }
            }}
          >
            {busy ? "Saving photo…" : "Use this dish photo"}
          </button>
          <button
            className="btn btn-ghost"
            disabled={busy}
            onClick={() => setPhoto(undefined)}
          >
            Keep current photo
          </button>
          <p className="text-xs text-mute">
            This picture will be public on your menu after you save it.
          </p>
        </div>
      )}
    </div>
  );
}
