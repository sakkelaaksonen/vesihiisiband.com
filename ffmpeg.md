# FFMPEG memo

## trim
 ffmpeg -ss 00:01:16 -to 00:46:35 -i doom-drool-min.mp4 -c copy doom-drool-min-trim.mp4

 

## 4k compressed
ffmpeg -i dooms-drool-trim.mp4 -c:v hevc_nvenc -preset p4 -rc vbr -cq 24 -c:a aac -b:a 128k  -movflags +faststart doom-min.mp4

## 2GB target
ffmpeg -i dooms-drool-trim.mp4 -c:v h264_nvenc -vf scale=1920:-2 -rc vbr -cq 20 -maxrate 6000k -bufsize 12000k -c:a aac -b:a 128k -movflags +faststart doom-drool-min.mp4
