import Image from "next/image";
import { Monitor, Smartphone } from "lucide-react";
import { cropPhoto, fullPhoto, photoPosition } from "@/lib/team-photo-crop";
import type { PhotoSelection } from "@/lib/upload-team-photo";

type Props = { src?: string; selection?: PhotoSelection };

export function TeamCoverPreviews(props: Props) {
  return (
    <div className="cover-previews">
      <div>
        <span><Monitor size={14} />电脑端</span>
        <TeamCoverPreview {...props} />
      </div>
      <div>
        <span><Smartphone size={14} />手机端</span>
        <TeamCoverPreview {...props} mobile />
      </div>
    </div>
  );
}

// Match the image area, gradient and focal point of the 1184px and 390px home banners.
export function TeamCoverPreview({ src, selection, mobile = false }: Props & { mobile?: boolean }) {
  const image = selection?.image.src ?? src;
  const position = selection && photoPosition(fullPhoto(selection.image), cropPhoto(
    selection.crop, mobile ? 390 * 0.64 / 112 : 1184 * 0.62 / 216, 1, 0.5, mobile ? 0.68 : 0.7
  ));
  return (
    <div className={mobile ? "cover-sample cover-sample-mobile" : "cover-sample"}>
      {image && <div>
        <Image unoptimized src={image} width={640} height={240} style={position}
          alt={mobile ? "手机封面预览" : "电脑封面预览"} />
      </div>}
      <strong>球队数据中心</strong>
    </div>
  );
}
