FROM node:24-bookworm-slim AS frontend
WORKDIR /src
COPY package*.json ./
RUN npm ci --ignore-scripts
COPY src ./src
COPY app.css main.tsx tsconfig.json index.html ./
RUN npm run build

FROM mcr.microsoft.com/dotnet/sdk:11.0 AS build
WORKDIR /src
COPY Ledgerdesk.csproj ./
RUN dotnet restore
COPY *.cs ./
COPY Migrations ./Migrations
COPY --from=frontend /src/wwwroot ./wwwroot
RUN dotnet publish -c Release -o /out --no-restore

FROM mcr.microsoft.com/dotnet/aspnet:11.0
WORKDIR /app
COPY --from=build /out ./
COPY start.sh ./
USER $APP_UID
EXPOSE 10000
ENTRYPOINT ["sh","/app/start.sh"]
